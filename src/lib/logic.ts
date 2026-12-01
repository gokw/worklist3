// ==============================================================
// タスクのライフサイクルロジック
// Excel版 modTask(開始・終了・中断)/ 繰り返し生成のロジックを踏襲
// ==============================================================
import type { DerivedStatus, RepeatConfig, Task, WorkMode } from "../types";
import {
  addToDate,
  hhmmToMin,
  minToHHMM,
  monthlyNominalDate,
  nextBusinessWeekday,
  nowHHMM,
  rollToBusinessDay,
  todayStr,
  yearlyNominalDate,
} from "./date";

/**
 * 入力タイトルに「部分一致」する既存タスクのうち、最近更新されたもののカテゴリを返す。
 * 見つからなければ空文字。新規タスクのカテゴリ初期値の推測に使う(Issue #2)。
 */
export function suggestCategoryByTitle(tasks: Task[], title: string): string {
  const t = title.trim();
  if (t.length < 2) return ""; // 短すぎる入力では推測しない
  const matches = tasks
    .filter((x) => {
      if (!x.category || !x.title) return false;
      // 互いに含み合う関係(どちらかが2文字以上)なら「類似」とみなす
      return (x.title.length >= 2 && t.includes(x.title)) || x.title.includes(t);
    })
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)); // 新しい順
  return matches[0]?.category ?? "";
}

/** 使用中のカテゴリを文字順で返す(重複除去・空除去) */
export function collectCategories(tasks: Task[]): string[] {
  return [...new Set(tasks.map((t) => t.category).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, "ja")
  );
}

/**
 * カテゴリ絞り込みの候補(Issue #133)。
 * 途中一致・英字の大文字小文字は区別しない。頭から一致するものを先に、
 * その中では元の並び(文字順)を保つ。空(空白のみ)なら全件。
 */
export function matchCategories(categories: string[], query: string): string[] {
  const q = query.trim().toLowerCase();
  if (q === "") return categories;
  const head: string[] = [];
  const rest: string[] = [];
  for (const c of categories) {
    const i = c.toLowerCase().indexOf(q);
    if (i === 0) head.push(c);
    else if (i > 0) rest.push(c);
  }
  return [...head, ...rest];
}

/**
 * カテゴリ絞り込みで「カテゴリ未設定」を表す内部値(Issue #137)。
 * 空文字は「全カテゴリ(絞り込まない)」に使っているので別の値が要る。
 * 制御文字なので、入力されたカテゴリ名とはぶつからない。
 */
export const NO_CATEGORY = "\u0000";
/** 「カテゴリ未設定」の見せ方 */
export const NO_CATEGORY_LABEL = "(未設定)";

/** 絞り込みの値を画面に出す文字にする(未設定だけ言い換える) */
export function categoryFilterLabel(filter: string): string {
  return filter === NO_CATEGORY ? NO_CATEGORY_LABEL : filter;
}

/** タスクのカテゴリが絞り込みに合うか。"" は全カテゴリ、NO_CATEGORY は空のものだけ */
export function matchesCategoryFilter(category: string, filter: string): boolean {
  if (filter === "") return true;
  if (filter === NO_CATEGORY) return !category;
  return category === filter;
}

/**
 * カテゴリ絞り込みの候補(Issue #137)。matchCategories の結果の先頭に「未設定」を足す。
 * 「未設定」は、未設定のタスクがあるときだけ出す。打っている間は表示名
 * 「(未設定)」との途中一致で出し入れする(「未設定」「未」でも出る)。
 */
export function categoryFilterOptions(
  categories: string[],
  hasUncategorized: boolean,
  query: string
): string[] {
  const named = matchCategories(categories, query);
  if (!hasUncategorized) return named;
  const q = query.trim().toLowerCase();
  return q === "" || NO_CATEGORY_LABEL.includes(q) ? [NO_CATEGORY, ...named] : named;
}

export function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** 新規タスクの雛形を作る */
export function createTask(partial: Partial<Task>): Task {
  const now = new Date().toISOString();
  return {
    id: newId(),
    title: "",
    scope: "work",
    category: "",
    importance: "C",
    waiting: false,
    estimateMin: 0,
    memos: ["", "", ""],
    links: [],
    createdAt: now,
    updatedAt: now,
    date: todayStr(),
    ...partial,
  };
}

/** 表示用ステータスを実績から自動判定する(Excel版と同じ考え方) */
export function derivedStatus(task: Task): DerivedStatus {
  if (task.actEnd) return "done";
  if (task.actStart) return "running";
  if (task.waiting) return "waiting";
  return "notStarted";
}

/**
 * ランダム開始(🎲)の候補(Excel版 StartRandomTodayTask 踏襲)。
 *   選択があれば選択したタスクだけ、無ければ全タスクを元にする(#131)。
 *   そこから「日付なし or 表示中の日付」「開始予定なし」「未開始(待ちは除く)」「モード一致」で絞る。
 *   選択があって該当0件でも全体へは広げない(選んだ範囲の外から始めないため)。
 */
export function randomStartCandidates(
  tasks: Task[],
  opts: { date: string; mode: WorkMode; selectedIds: readonly string[] }
): { candidates: Task[]; fromSelection: boolean } {
  const fromSelection = opts.selectedIds.length > 0;
  const sel = new Set(opts.selectedIds);
  const pool = fromSelection ? tasks.filter((t) => sel.has(t.id)) : tasks;
  const candidates = pool.filter(
    (t) =>
      (!t.date || t.date === opts.date) &&
      !t.planStart &&
      derivedStatus(t) === "notStarted" &&
      (opts.mode === "all" || t.scope === opts.mode)
  );
  return { candidates, fromSelection };
}

// ---------- 計算列(Excel版 G/J/O 列の数式を踏襲) ----------

/** 終了予定 = 開始予定 + 見積(Excel G列) */
export function planEnd(task: Task): string | undefined {
  const start = hhmmToMin(task.planStart);
  if (start === undefined || !task.estimateMin) return undefined;
  return minToHHMM(start + task.estimateMin);
}

/** 実績時間(分)= 終了実績 − 開始実績(Excel J列)。日をまたいだら24h折り返し */
export function actMin(task: Task): number | undefined {
  const s = hhmmToMin(task.actStart);
  const e = hhmmToMin(task.actEnd);
  if (s === undefined || e === undefined) return undefined;
  return e >= s ? e - s : e - s + 1440;
}

/** 残り時間 = 終了済みなら0、未終了なら見積(Excel O列) */
export function remainMin(task: Task): number {
  return task.actEnd ? 0 : task.estimateMin;
}

/**
 * 実行中タスクの終了予定時刻 HH:MM(= 開始実績 + 見積)。#68
 * 開始実績が無い/見積が0なら undefined(終了時刻を出せない)。
 */
export function runningPlanEnd(task: Task): string | undefined {
  const start = hhmmToMin(task.actStart);
  if (start === undefined || !task.estimateMin) return undefined;
  return minToHHMM(start + task.estimateMin);
}

/**
 * 実行中タスクの残り時間(分)を、その日の「今の分」nowMin 基準で返す。#68
 *   残り = 見積 − 経過(= now − 開始実績)。負なら終了予定を過ぎている(超過)。
 *   日をまたいで動かし続けている場合は 24h 折り返しで経過を数える。
 *   開始実績が無ければ undefined。
 */
export function runningRemainMin(task: Task, nowMin: number): number | undefined {
  const start = hhmmToMin(task.actStart);
  if (start === undefined) return undefined;
  let elapsed = nowMin - start;
  if (elapsed < 0) elapsed += 1440; // 日跨ぎ
  return task.estimateMin - elapsed;
}

/**
 * その日の最終終了時刻(終了実績の最大)を返す。無ければ undefined。
 * Excel版 I4 = MAX(終了実績) 相当。「続き時間」ボタンの初期値に使う。
 */
export function lastEndTimeOfDay(tasks: Task[], date: string): string | undefined {
  const ends = tasks
    .filter((t) => (t.date ?? "") === date && t.actEnd)
    .map((t) => t.actEnd as string);
  if (ends.length === 0) return undefined;
  return ends.reduce((a, b) => (a >= b ? a : b));
}

/** 期限切れか(完了タスクは対象外) */
export function isOverdue(task: Task): boolean {
  return !!task.deadline && !task.actEnd && task.deadline < todayStr();
}

/** 期限当日か(完了タスクは対象外) */
export function isDueToday(task: Task): boolean {
  return !!task.deadline && !task.actEnd && task.deadline === todayStr();
}

/**
 * 集中表示(#151)で隠すタスクか。
 *   隠す: 重要度D / 開始予定時刻の無いE / 待ち
 *   例外(隠さない): 完了(「完了:」の絞り込みに任せる)・実行中・期限切れ・期限当日・時刻ありのE
 *   E は「最低優先度ではない」(#144)ので、時刻を決めたものはその日の予定として残す。
 *   期限切れ・当日を残すのは、待ちの催促忘れを防ぐため。
 */
export function isHiddenByFocus(task: Task): boolean {
  if (task.actEnd || task.actStart) return false;
  if (isOverdue(task) || isDueToday(task)) return false;
  if (task.importance === "D") return true;
  if (task.importance === "E" && !task.planStart) return true;
  return task.waiting;
}

// ---------- 開始・終了 ----------

/** タスク開始: 開始実績=今。待ちフラグは解除(Excel StartTask 踏襲) */
export function startTask(task: Task, time?: string): Task {
  return {
    ...task,
    actStart: time ?? nowHHMM(),
    actEnd: undefined,
    waiting: false,
    date: task.date ?? todayStr(),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * タスク終了: 終了実績=今、待ちフラグは自動解除。
 * 繰り返し設定があれば次回タスクも生成して返す(Excel EndTask 踏襲)。
 */
export function endTask(
  task: Task,
  time?: string
): { updated: Task; next?: Task } {
  const updated: Task = {
    ...task,
    actEnd: time ?? nowHHMM(),
    waiting: false,
    updatedAt: new Date().toISOString(),
  };
  const next = task.repeat ? generateNextOccurrence(updated) : undefined;
  return { updated, next };
}

/**
 * 繰り返しの「次回日」を算出する(#30 / #66)。
 *   - 曜日指定の週: その曜日群の次の該当日。土日祝ならさらに次へ(同曜日群を維持)。
 *   - 固定日(毎月X日 / 毎年X月X日):
 *       ・予定日基準(schedule): 名目日をそのまま返す(土日祝でも丸めない)。基準日が
 *         属するサイクルの該当日(基準日以下の直近)を起点にするので、基準日が該当日を
 *         過ぎていても翌々月へ飛ばず、丸め後の日付を基準にしてもループしない(#66)。
 *       ・完了トリガー(afterComplete): 完了日以降の名目日から算出し、土日祝なら前営業日へ。
 *   - それ以外(N日ごと / 単純な月・年後): 単純加算(休日回避しない)。
 */
export function computeRepeatNextDate(repeat: RepeatConfig, baseDate: string): string {
  const { unit, interval, weekdays, dayOfMonth, month } = repeat;
  const schedule = repeat.mode === "schedule";
  if (unit === "week" && weekdays && weekdays.length > 0) {
    return nextBusinessWeekday(baseDate, weekdays);
  }
  if (unit === "month" && dayOfMonth) {
    const nominal = monthlyNominalDate(baseDate, interval, dayOfMonth, schedule);
    return schedule ? nominal : rollToBusinessDay(nominal, -1);
  }
  if (unit === "year" && month && dayOfMonth) {
    const nominal = yearlyNominalDate(baseDate, interval, month, dayOfMonth, schedule);
    return schedule ? nominal : rollToBusinessDay(nominal, -1);
  }
  return addToDate(baseDate, unit, interval);
}

/**
 * 繰り返し設定から次回タスクを生成する。
 *
 * **期限(deadline)は引き継がない(#115)。** 次回分は別のタスクであり、元タスクの
 * 期限は前回分に対して決めた締切なので、そのまま持ち込むと生成直後から期限切れになる。
 * 以前は元の期限を繰り返し間隔ぶんずらして付けていたが、日付の算出式
 * (computeRepeatNextDate)と別式だったため、曜日指定・完了トリガー・月末では
 * 期限が実施日より前になるなど破綻していた。次回分に締切があるときは手で入れる。
 */
export function generateNextOccurrence(task: Task): Task {
  const repeat = task.repeat as RepeatConfig;
  // 定期=元の日付基準 / 完了トリガー=完了日(今日)基準
  const baseDate =
    repeat.mode === "afterComplete" ? todayStr() : task.date ?? todayStr();

  const nextDate = computeRepeatNextDate(repeat, baseDate);

  return createTask({
    title: task.title,
    scope: task.scope,
    category: task.category,
    importance: task.importance,
    estimateMin: task.estimateMin,
    date: nextDate,
    // Excel版: R=開始予定をコピー / r=しない
    planStart: repeat.copyPlanStart ? task.planStart : undefined,
    repeat,
    memos: [...task.memos],
    links: [...task.links],
  });
}

/**
 * タスクを「完了にせず」次の日程へ延期する(Issue #6 / #37)。
 * 現在の日付を基準に次の日程へ移動する。同じタスクを動かす。
 *   - 繰り返しなし: 翌営業日へ(土日祝は飛ばす)。
 *   - 繰り返しあり: 次回の日程へ(曜日指定はその曜日/それ以外は N単位後)。
 *     ※ 繰り返し次回日の休日回避はフェーズ2で対応(#30)。ここでは現状の算出を踏襲。
 *
 * **延期で動かすのは「いつやるか」だけ。** タスクの性質は何も変えない。
 *
 * - **期限(deadline)は動かさない(#115)。** 期限は相手と約束した締切で、
 *   こちらの都合で作業日をずらしても変わらないため。
 * - **待ちフラグ(waiting)は解除しない(#122)。** 待ちは「相手の返事を待っている」
 *   という状態で、作業日を明日へずらしても待っていることに変わりはない。
 *   解除すると、着手できないタスクが着手できるものとして一覧に並び、しかも
 *   画面のどこにも「待ちを外した」と出ないので黙って状態が失われる。
 *
 * どちらも #6 の依頼に無い挙動が紛れ込んだまま「現状どおり」として引き継がれて
 * いたもので、#115 と #122 で廃止した。待ちを外したいときは W キーで明示的に切る。
 */
export function postponeTask(task: Task): Task {
  const base = task.date ?? todayStr();
  const r = task.repeat;
  // 繰り返しなし: 翌日にしてから、休日なら翌営業日へ(#37。金→月)
  // 繰り返しあり: 次回日を休日回避込みで算出(固定日=前営業日 等。#30)
  const nextDate = r
    ? computeRepeatNextDate(r, base)
    : rollToBusinessDay(addToDate(base, "day", 1), 1);
  return {
    ...task,
    date: nextDate,
    // 実績のクリアは保険。延期できるのは未開始のタスクだけ(#15。App の handlePostpone が
    // 絞り込む)なので、ここへ来る時点で実績は入っていない
    actStart: undefined,
    actEnd: undefined,
    updatedAt: new Date().toISOString(),
  };
}

// ---------- 中断(割り込み) Excel InterruputTask 踏襲 ----------

export interface InterruptResult {
  /** 元タスク: 消化分として確定(見積=実績、終了=今、完了) */
  consumed: Task;
  /** 残りタスク: 残見積を引き継いだ未着手タスクとして生成 */
  remainder: Task;
  /** 割込みタスク(名前が入力された場合のみ): 即開始状態で生成 */
  interrupt?: Task;
}

export function interruptTask(
  task: Task,
  interruptTitle?: string,
  interruptEstimateMin?: number
): InterruptResult {
  const now = nowHHMM();
  const ended: Task = {
    ...task,
    actEnd: now,
    waiting: false,
    updatedAt: new Date().toISOString(),
  };
  const consumedMin = actMin(ended) ?? 0;
  const remainingMin = Math.max(task.estimateMin - consumedMin, 0);

  // 1) 元タスク: 見積を「消化した分」に書き換えて確定
  const consumed: Task = { ...ended, estimateMin: consumedMin };

  // 2) 残りタスク: 開始予定・実績をクリアし、見積=残り
  const remainder = createTask({
    title: task.title,
    scope: task.scope,
    category: task.category,
    importance: task.importance,
    date: task.date ?? todayStr(),
    estimateMin: remainingMin,
    deadline: task.deadline,
    repeat: task.repeat,
    memos: [...task.memos],
    links: [...task.links],
    parentId: task.parentId,
  });

  // 3) 割込みタスク(任意): 開始予定=今、開始実績=今 で即スタート
  let interrupt: Task | undefined;
  if (interruptTitle && interruptTitle.trim() !== "") {
    interrupt = createTask({
      title: interruptTitle.trim(),
      scope: task.scope,
      category: task.category,
      date: todayStr(),
      estimateMin: interruptEstimateMin ?? 0,
      planStart: now,
      actStart: now,
    });
  }

  return { consumed, remainder, interrupt };
}

// ---------- 待ち(Excel版 WaitTask 踏襲) ----------

/** 待ちフラグのトグル(未完了タスク用) */
export function toggleWaiting(task: Task): Task {
  return { ...task, waiting: !task.waiting, updatedAt: new Date().toISOString() };
}

/**
 * 完了タスクから「待ちタスク」を複製する(Excel版 WaitTask 踏襲)。
 * 見積=0、開始予定・実績はクリアし、待ちフラグを立てる。
 */
export function createWaitCopy(task: Task): Task {
  return createTask({
    title: task.title,
    scope: task.scope,
    category: task.category,
    importance: task.importance,
    date: task.date,
    estimateMin: 0,
    deadline: task.deadline,
    memos: [...task.memos],
    links: [...task.links],
    parentId: task.parentId,
    waiting: true,
  });
}

// ---------- 複製 ----------

/**
 * タスクを複製する(実行状態はリセットした新規タスク)。Issue #1
 * Issue #13: 開始予定時刻(planStart)は引き継がない。コピーは別の時間に置くのが普通で、
 * 同じ時刻に2件並ぶと連続時刻設定や予定ビューが乱れるため。見積(作業の長さ)は残す。
 *
 * Issue #70: 繰り返し設定を引き継ぐかを選べるようにする。
 *   includeRepeat=false(既定): 繰り返し設定なしの単発タスクとして複製する。
 *     繰り返しタスクを丸ごと複製すると定期タスクが2本に増えてしまい、意図せず
 *     両方から次回分が生成される。「この1回分だけ複製したい」ケースの方が多いので既定にする。
 *   includeRepeat=true: 繰り返し設定も含めて丸ごと複製する。
 */
export function copyTask(task: Task, opts?: { includeRepeat?: boolean }): Task {
  return createTask({
    title: task.title,
    scope: task.scope,
    category: task.category,
    importance: task.importance,
    date: task.date,
    estimateMin: task.estimateMin,
    deadline: task.deadline,
    repeat: opts?.includeRepeat ? task.repeat : undefined,
    memos: [...task.memos],
    links: [...task.links],
  });
}

// ---------- 連続開始時刻の自動設定(Excel SetSequentialStartHHMM 踏襲) ----------

/**
 * 複数タスクへ、見積時間を積み上げて連続的に開始予定時刻を設定する。
 * firstStart: 最初のタスクの開始時刻(HH:MM)
 */
export function setSequentialStart(tasks: Task[], firstStart: string): Task[] {
  let cursor = hhmmToMin(firstStart) ?? 0;
  return tasks.map((t) => {
    const updated: Task = {
      ...t,
      planStart: minToHHMM(cursor),
      updatedAt: new Date().toISOString(),
    };
    cursor += t.estimateMin;
    return updated;
  });
}
