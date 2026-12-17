// ==============================================================
// 自動バックアップ層(方針)
//   localStorage(主保存)はそのまま。その上に「控え」を足す。
//     - ミラー      : 変更のたび(デバウンス)に最新の全件を1ファイルへ上書き
//     - ローテーション: 日次コピーを14日分保持し、古いものは自動削除
//     - サニティガード: 壊れて空/激減したデータを、無傷の控えへ焼き付けない
//   未接続・権限拒否・書き込み失敗でもアプリ本体は動き続ける(付加機能)。
//
//   「どこへ、どう書くか」は BackupTarget(backupTargets/)へ委譲する。
//   ここに残るのは保存先によらない方針だけなので、フェイクの保存先を差せば
//   デバウンス・ガード・ローテーション判定を単体テストできる。
// ==============================================================
import type { Task } from "../types";
import { serializeTasks } from "./storage";
import { addToDate, nowHHMM, todayStr } from "./date";
import { failureDetail } from "./errorDetail";
import { gzipSupported } from "./gzip";
import type {
  BackupBody,
  BackupTarget,
  BackupTargetId,
  ConnectResult,
  SideEntry,
} from "./backupTargets/types";
import { FsaBackupTarget } from "./backupTargets/fsa";
import {
  batonAllowsWrite,
  deviceId,
  getBatonState,
  rescueStamp,
  resolveRole,
  setBatonState,
  cacheRole,
  staleWarning,
} from "./baton";
import { GdriveBackupTarget } from "./backupTargets/gdrive";

/** ローテーションの世代保持数(日)。これより古い日付のファイルは自動削除 */
const KEEP_DAYS = 14;
/** 急減とみなす条件: 前回比50%以上減 かつ 5件以上減 */
const GUARD_DROP_RATIO = 0.5;
const GUARD_DROP_MIN = 5;

export interface BackupState {
  /** 現在の保存先が、この環境で使えるか */
  supported: boolean;
  connected: boolean;
  /** 現在の保存先(ローカルフォルダ / Googleドライブ) */
  targetId: BackupTargetId;
  targetLabel: string;
  /** 接続先の表示名(フォルダ名 / 端末名) */
  dirName: string;
  /** 最終バックアップ成功時刻(HH:MM)。未実施なら空 */
  lastSuccessAt: string;
  /** 直近のエラー/ガード保留の説明。空なら異常なし */
  problem: string;
  /** 権限切れなどで再接続(ユーザー操作)が必要か */
  needsReconnect: boolean;
  /**
   * 圏外・オフラインで未送信の控えを抱えているか。
   * 移動のたびに警告を出すと実用に耐えないため、これは異常として扱わない。
   */
  offline: boolean;
  /** 圧縮して保管するか */
  compress: boolean;
  /** この環境で gzip が使えるか(使えなければ選択肢を出さない) */
  compressSupported: boolean;
  /** 警告を一時停止している期限(ms)。0=停止していない。Issue #20 */
  snoozedUntil: number;
}

// -------------------------------------------------------------
// 保存先
// -------------------------------------------------------------
const fsaTarget = new FsaBackupTarget();
const gdriveTarget = new GdriveBackupTarget();
const targets: Record<BackupTargetId, BackupTarget> = {
  fsa: fsaTarget,
  gdrive: gdriveTarget,
};

/** 前回選んでいた保存先。使えない環境ならローカルへ落とす */
const LS_TARGET = "worklist3.backup.target";

function initialTarget(): BackupTarget {
  // 読み込み時点ではブラウザの外(テスト等)にいることがある
  const saved = typeof localStorage === "undefined" ? null : localStorage.getItem(LS_TARGET);
  const t = saved === "gdrive" ? gdriveTarget : fsaTarget;
  return t.supported ? t : fsaTarget;
}

let current: BackupTarget = initialTarget();

/** 登録済みの保存先(UIの選択肢。非対応の環境のものも含む) */
export function backupTargets(): BackupTarget[] {
  return Object.values(targets).filter((t): t is BackupTarget => Boolean(t));
}

/** サニティガードの比較元は保存先ごとに持つ(切り替えで比較元がずれないように) */
const lastBackedUpCount = new Map<BackupTargetId, number | null>();

function prevCount(): number | null {
  return lastBackedUpCount.get(current.id) ?? null;
}

let state: BackupState = {
  supported: current.supported,
  connected: false,
  targetId: current.id,
  targetLabel: current.label,
  dirName: "",
  lastSuccessAt: "",
  problem: "",
  needsReconnect: false,
  offline: false,
  compress: current.compress,
  compressSupported: gzipSupported,
  snoozedUntil: 0,
};

/**
 * バックアップが要注意状態か(スヌーズは考慮しない、生の異常判定)。Issue #20
 * 権限切れ、または接続中なのに書き込み失敗/ガード保留が起きている状態。
 * オフラインは復帰すれば自然に解消するので、異常には数えない。
 */
export function backupNeedsAttention(s: BackupState): boolean {
  return s.needsReconnect || (s.connected && s.problem !== "");
}

const listeners = new Set<(s: BackupState) => void>();

export function getBackupState(): BackupState {
  return state;
}

/** 状態変化の購読(App が state へ写して Toolbar に渡す) */
export function subscribeBackup(fn: (s: BackupState) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function setState(patch: Partial<BackupState>): void {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn(state));
}

/** トースト通知の差し込み口(App の showToast を繋ぐ) */
let notify: (msg: string) => void = () => {};
export function setBackupNotifier(fn: (msg: string) => void): void {
  notify = fn;
}

// -------------------------------------------------------------
// 警告の停止(スヌーズ)。Issue #20。メモリのみ=リロードで解除
// -------------------------------------------------------------
let snoozeUntil = 0;
let snoozeTimer: number | undefined;
/** 異常を1度トーストしたら success まで繰り返さない(書き込み毎の連発を防ぐ) */
let warned = false;

/** 異常を状態へ反映し、スヌーズ中でなく未通知なら1度だけトーストする */
function reportProblem(problem: string, extra?: Partial<BackupState>): void {
  setState({ problem, ...extra });
  if (!warned && Date.now() >= snoozeUntil) notify(`⚠ ${problem}`);
  warned = true;
}

/** ◯分だけ警告を止める(15/30/60分を想定)。期限が来たら状態を更新して警告を出し直す */
export function snoozeBackupWarning(minutes: number): void {
  snoozeUntil = Date.now() + minutes * 60_000;
  setState({ snoozedUntil: snoozeUntil });
  window.clearTimeout(snoozeTimer);
  snoozeTimer = window.setTimeout(() => {
    snoozeUntil = 0;
    setState({ snoozedUntil: 0 });
    warned = false;
  }, minutes * 60_000);
}

export function clearBackupSnooze(): void {
  snoozeUntil = 0;
  window.clearTimeout(snoozeTimer);
  setState({ snoozedUntil: 0 });
  warned = false;
}

// -------------------------------------------------------------
// 失敗の理由(#140)
// -------------------------------------------------------------
export { failureDetail };

/** 書き込み失敗の表示文。どの段階で落ちたかと、理由を添える */
export function writeFailureMessage(step: string, e: unknown): string {
  const detail = failureDetail(e);
  const parts = [step, detail].filter(Boolean).join(": ");
  return parts ? `バックアップの書き込みに失敗しました(${parts})` : "バックアップの書き込みに失敗しました";
}

// -------------------------------------------------------------
// サニティガード
// -------------------------------------------------------------
/**
 * 書こうとしているデータが「壊れた結果の空/激減」でないか。
 * 上書きしてはいけない場合、その理由を返す(問題なければ空文字)。
 */
export function guardReason(count: number, prev: number | null): string {
  if (prev === null || prev === 0) return ""; // 比較元が無いので判定しない
  if (count === 0)
    return `タスクが0件になったため、バックアップへの上書きを保留しました(控えは${prev}件のまま)`;
  const dropped = prev - count;
  if (dropped >= GUARD_DROP_MIN && dropped >= prev * GUARD_DROP_RATIO)
    return `${prev}件→${count}件と急減したため、バックアップへの上書きを保留しました(控えは${prev}件のまま)`;
  return "";
}

// -------------------------------------------------------------
// ローテーション
// -------------------------------------------------------------
/** 保持期間を過ぎた日次コピーを選ぶ。規約外のファイル名は listDaily が弾いている */
export function expiredDailyDates(dates: string[], today: string, keepDays = KEEP_DAYS): string[] {
  const oldestKept = addToDate(today, "day", -(keepDays - 1));
  return dates.filter((d) => d < oldestKept);
}

/** 実行中の掃除。起動時の掃除と書き込み後の掃除が重なっても1回にまとめる */
let sweeping: Promise<void> | null = null;

async function sweepRotation(): Promise<void> {
  const entries = await current.listDaily();
  const expired = new Set(expiredDailyDates(entries.map((e) => e.date), todayStr()));
  for (const e of entries) {
    if (!expired.has(e.date)) continue;
    // 後片付けなので、1件消せなくても残りは続行する
    try {
      await current.deleteDaily(e);
    } catch (err) {
      console.error(`古い世代 ${e.name} を消せませんでした`, err);
    }
  }
}

function cleanupRotation(): Promise<void> {
  if (!sweeping) {
    sweeping = sweepRotation().finally(() => {
      sweeping = null;
    });
  }
  return sweeping;
}

// -------------------------------------------------------------
// 書き込み
// -------------------------------------------------------------
function bodyOf(tasks: Task[]): BackupBody {
  return {
    count: tasks.length,
    toJson: (pretty: boolean) => serializeTasks(tasks, pretty),
  };
}

/** ネットワーク起因の失敗か(オフライン扱いにしてよいか) */
function isOffline(e: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  return e instanceof TypeError; // fetch のネットワークエラー
}

/**
 * 書き込み直前の手番確認(#91 §4.6)。
 * 手番を失っていたら、手元のデータを救出ファイルへ書き出してから降格し、false を返す。
 *
 * 降格に気づけるのは手番ファイルを読めたとき＝オンラインのときなので、
 * 救出ファイルは必ず書ける。読めなかった場合はキャッシュを正として続行する
 * (ここで悲観的に止めると、圏外のスマートフォンで打刻できなくなる)。
 */
async function ensureStillOwner(tasks: Task[]): Promise<boolean> {
  const baton = getBatonState();
  if (!baton.enabled || current.id !== "gdrive") return true;
  const drive = current as GdriveBackupTarget;

  let owner;
  try {
    owner = await drive.readOwner();
  } catch {
    return true; // 読めない = 通信不良。キャッシュを正として書き続ける
  }
  const role = resolveRole(owner, deviceId());
  if (role !== "guest") return true;

  // 奪われていた。手元の未送信ぶんを救い出してから読み取り専用へ落とす
  let rescued = "";
  try {
    rescued = await drive.writeSideFile(bodyOf(tasks), "救出", deviceId(), rescueStamp(new Date()));
  } catch (e) {
    console.error("救出ファイルの書き出しに失敗しました", e);
  }
  const ownerName = owner?.deviceName ?? "";
  cacheRole("guest", ownerName);
  setBatonState({ role: "guest", ownerName, rescuedFile: rescued });
  pending = null;
  return false;
}

/**
 * ミラー+日次コピーを書く。
 *   skipGuard: サニティガードを無視する(💾メニューの「今すぐバックアップ」だけ)
 *   explicit : ユーザーの明示操作。Drive の権限切れを黙って保留せず、その場で結果を返す
 */
async function writeBackup(
  tasks: Task[],
  opts: { skipGuard: boolean; explicit: boolean }
): Promise<void> {
  if (!state.connected) return;

  // 手番制ON のときは、書く直前に「まだ自分が更新側か」を確かめる(#91 §4.6)。
  // 他端末に奪われていたら、ミラーではなく救出ファイルへ逃がして降格する。
  // ミラーへ書くと他端末の系譜を壊すので、ここは必ず書き込みより前に通す。
  if (!(await ensureStillOwner(tasks))) return;

  const reason = opts.skipGuard ? "" : guardReason(tasks.length, prevCount());
  if (reason) {
    reportProblem(reason);
    return;
  }

  // どの段階で落ちたかを失敗の表示に添える(#140)
  let step = "権限の確認";
  try {
    if (!(await current.ensureWritable())) {
      // §3-5(#96): Drive のトークン失効は、まず「次のユーザー操作での無音取り直し」に
      // 賭けて黙って保留する(スナップショットは pending に戻す)。警告を出すのは、
      // その取り直しも失敗して「人の操作でしか直らない」と確定してから。
      // 明示操作(explicit)のときは保留せず、その場で結果を返す。
      if (!opts.explicit && current.id === "gdrive" && !awaitingGestureRenewal) {
        awaitingGestureRenewal = true;
        if (!pending) pending = tasks;
        return;
      }
      reportProblem("バックアップ先の権限が切れています。💾メニューから再接続してください", {
        needsReconnect: true,
      });
      return;
    }
    const body = bodyOf(tasks);
    step = "最新の控え";
    await current.writeMirror(body);
    step = "日次の控え";
    await current.writeDaily(body, todayStr());
    // ここまで来れば控えは取れている。以降の失敗で「失敗」と報告しない
    lastBackedUpCount.set(current.id, tasks.length);
    warned = false; // 成功したら次の異常はまた1度通知する
    awaitingGestureRenewal = false; // 書けたのなら取り直し待ちは解けている
    setState({ lastSuccessAt: nowHHMM(), problem: "", needsReconnect: false, offline: false });
    await cleanupRotation().catch((e) => console.error("古い世代の掃除に失敗しました", e));
  } catch (e) {
    // ローカルフォルダは回線と無関係。TypeError を圏外と取り違えて黙らせない(#140)
    if (current.id === "gdrive" && isOffline(e)) {
      // 圏外は異常ではない。復帰時に自動で書き直すので、警告は出さず状態だけ示す
      setState({ offline: true });
      return;
    }
    console.error("バックアップの書き込みに失敗しました", step, e);
    reportProblem(writeFailureMessage(step, e));
  }
}

// -------------------------------------------------------------
// デバウンス + 直列化
// -------------------------------------------------------------
let flushTimer: number | undefined;
let pending: Task[] | null = null;
let writing = false;

async function flush(): Promise<void> {
  if (writing || !state.connected || !pending) return; // 前の書き込みが終わるまで待つ
  if (awaitingGestureRenewal) return; // トークンの取り直し待ち。成功時に flush し直す(§3-5)
  const tasks = pending;
  pending = null;
  writing = true;
  try {
    await writeBackup(tasks, { skipGuard: false, explicit: false });
  } finally {
    writing = false;
    if (pending) void flush(); // 書き込み中に来た変更を拾う
  }
}

/** タスクが変わったことを知らせる(App の保存useEffectから呼ぶ)。非同期・非ブロッキング */
export function notifyTasksChanged(tasks: Task[]): void {
  latestTasks = tasks; // 未接続でも控えておく(操作起点の自動復帰で使う。§3-4)
  if (!state.connected) return;
  if (!batonAllowsWrite()) return; // 手番の無い端末は控えも書かない(#91 §4.3)
  pending = tasks;
  window.clearTimeout(flushTimer);
  flushTimer = window.setTimeout(() => void flush(), current.debounceMs);
}

/** ユーザーの明示操作による即時バックアップ。ガード保留を解除する手段でもある */
export async function backupNow(tasks: Task[]): Promise<void> {
  if (!state.connected) return;
  window.clearTimeout(flushTimer);
  pending = null;
  await writeBackup(tasks, { skipGuard: true, explicit: true });
  if (!state.problem) notify(`バックアップしました(${tasks.length}件)`);
}

/** Ctrl+S の結果(#170) */
export type GuardedBackupResult =
  | { kind: "ok"; count: number }
  | { kind: "notConnected" }
  | { kind: "guarded"; reason: string }
  | { kind: "failed"; problem: string };

/**
 * Ctrl+S による即時バックアップ(#170)。backupNow と違い**サニティガードは効かせたまま**。
 * 反射的に押されがちなキーなので、壊れた直後の1回で控え(今日の日次を含む)を潰さない。
 * 強制的に上書きできるのは、今までどおり💾メニューの〔今すぐバックアップ〕だけ。
 * 明示操作なので、Drive の権限切れは黙って保留せずその場で取り直す。
 */
export async function backupWithGuard(tasks: Task[]): Promise<GuardedBackupResult> {
  if (!state.connected) return { kind: "notConnected" };
  // 止めるときは保留中の変更(pending)を残す。自動の経路が同じ判定で扱い続ける
  const reason = guardReason(tasks.length, prevCount());
  if (reason) {
    reportProblem(reason);
    return { kind: "guarded", reason };
  }
  window.clearTimeout(flushTimer);
  pending = null;
  await writeBackup(tasks, { skipGuard: false, explicit: true });
  return state.problem ? { kind: "failed", problem: state.problem } : { kind: "ok", count: tasks.length };
}

/**
 * 画面を離れるとき(タブ非表示・ページ離脱)に、溜まっている変更を書き切る。
 * スマートフォンでは「アプリを離れて端末を置く」が典型的な離脱なので、
 * ここで書ければ実質的な損失窓はほぼ消える。
 * ただしページ破棄中の書き込みは完了が保証されないため、デバウンスの併用は続ける。
 */
export function flushBackupNow(): void {
  if (!state.connected || !pending) return;
  window.clearTimeout(flushTimer);
  void flush();
}

// -------------------------------------------------------------
// 接続・再接続・解除
// -------------------------------------------------------------
async function applyConnect(r: ConnectResult, tasks: Task[]): Promise<boolean> {
  latestTasks = tasks;
  awaitingGestureRenewal = false; // 接続をやり直したら保留状態は仕切り直す
  if (!r.ok) {
    setState({
      connected: false,
      dirName: r.displayName,
      needsReconnect: r.needsReconnect ?? false,
      problem: r.problem ?? "",
    });
    return false;
  }
  // 接続時に既存ミラーの件数を読み、サニティガードの比較元にする。
  // これが「localStorageが飛んで0件の状態で接続 → 良い控えを0件で潰す」を止める。
  lastBackedUpCount.set(current.id, await current.readMirrorCount());
  setState({
    connected: true,
    dirName: r.displayName,
    needsReconnect: false,
    problem: "",
    offline: false,
  });
  try {
    await cleanupRotation(); // 起動時の世代クリーンアップ
  } catch (e) {
    console.error("古い世代の掃除に失敗しました", e);
  }
  notifyTasksChanged(tasks);
  /**
   * **接続できた直後に手番を確かめる(#125)。**
   *
   * refreshBaton() は batonAvailable()(= 接続済み)でなければ何もしない。
   * 起動時の呼び出しは Drive への接続を待たずに走るため、**毎回そこで空振りしていた**。
   * そして接続が成立したあとに確かめ直す経路が無かったので、**起動してすぐ操作を
   * 始めると、他端末へ手番が移っていても気づけない**(バナーも出ず、編集も止まらない)。
   * 気づくのは最初の編集から30秒後、バックアップ直前の確認まで遅れ、そのぶんが
   * 救出ファイルへ回っていた。
   *
   * 待たない(void)。ここで待つと接続の完了が手番の往復ぶん遅れる。
   */
  void refreshBaton();
  return true;
}

/** バックアップ先を選ぶ(ユーザー操作起点) */
export async function chooseBackupDir(tasks: Task[]): Promise<void> {
  const r = await current.connect();
  if (await applyConnect(r, tasks)) notify(`バックアップ先を設定しました: ${r.displayName}`);
}

/** 起動時にバックアップ先を復元する。権限が切れていれば再接続を促すだけ */
export async function restoreBackupDir(tasks: Task[]): Promise<void> {
  if (!current.supported) return;
  await applyConnect(await current.restore(), tasks);
}

/** 権限切れからの再接続(ユーザー操作起点なので再要求を出せる) */
export async function reconnectBackupDir(tasks: Task[]): Promise<void> {
  const r = await current.reconnect();
  if (await applyConnect(r, tasks)) notify(`バックアップ先へ再接続しました: ${r.displayName}`);
}

/** 接続を解除する(保存先の中身は消さない) */
export async function disconnectBackupDir(): Promise<void> {
  await current.disconnect();
  lastBackedUpCount.set(current.id, null);
  pending = null;
  awaitingGestureRenewal = false;
  renewFailedAt = 0;
  window.clearTimeout(flushTimer);
  setState({
    connected: false,
    dirName: "",
    lastSuccessAt: "",
    problem: "",
    needsReconnect: false,
    offline: false,
  });
}

// -------------------------------------------------------------
// 保存先の切替・保管形式
// -------------------------------------------------------------
/** いまの保存先の実体(Drive固有の操作が要るときだけ使う) */
export function currentBackupTarget(): BackupTarget {
  return current;
}

export function getGdriveTarget(): GdriveBackupTarget {
  return gdriveTarget;
}

/**
 * 保存先を切り替える。切替前の保存先のファイルは消さない
 * (新しい保存先の世代が14日ぶん貯まるまでの保険になる)。
 */
export async function switchBackupTarget(id: BackupTargetId, tasks: Task[]): Promise<void> {
  if (current.id === id) return;
  const next = targets[id];
  if (!next) return;
  // 使えない保存先への切替も通す。ここで弾くと、その保存先を選べないまま
  // 「なぜ使えないか」の説明にも辿り着けず、今の保存先から戻れなくなる。
  // 使えない保存先は restore() が失敗するので、未接続として説明が出る。
  // 進行中の書き込み予約は捨てる(切替先へ書くべきなので)
  window.clearTimeout(flushTimer);
  pending = null;
  awaitingGestureRenewal = false;
  renewFailedAt = 0;
  current = next;
  if (typeof localStorage !== "undefined") localStorage.setItem(LS_TARGET, id);
  setState({
    supported: next.supported,
    targetId: next.id,
    targetLabel: next.label,
    compress: next.compress,
    connected: false,
    dirName: "",
    lastSuccessAt: "",
    problem: "",
    needsReconnect: false,
    offline: false,
  });
  warned = false;
  // 記憶している接続情報があれば黙って復帰する(無ければ未接続のまま)
  await applyConnect(await next.restore(), tasks);
}

/**
 * 保管形式(圧縮の有無)を切り替える。
 * 切替後に旧形式のミラーを片付けて、ミラーが常に1つだけになるようにする
 * (2つ並ぶと、復元のときにどちらが最新か分からなくなる)。
 */
export async function setBackupCompress(on: boolean, tasks: Task[]): Promise<void> {
  if (!gzipSupported || current.compress === on) return;
  current.setCompress(on);
  setState({ compress: on });
  if (state.connected) {
    // 先に新形式で書き切ってから、旧形式を片付ける。
    // 逆順だと、書き込みに失敗したときに控えが1つも無い瞬間ができる。
    await writeBackup(tasks, { skipGuard: true, explicit: true });
    if (!state.problem) {
      await current
        .removeStaleMirror()
        .catch((e) => console.error("旧形式のミラーを片付けられませんでした", e));
    }
  }
}

// -------------------------------------------------------------
// オフラインからの復帰
// -------------------------------------------------------------
if (typeof window !== "undefined") {
  // 圏外の間に溜めた最新スナップショットを、回線が戻ったら書き直す。
  // pending は最新の1件だけを持つ設計なので、差分を積み上げる必要はない。
  window.addEventListener("online", () => {
    if (state.connected && pending) void flush();
  });
}

// -------------------------------------------------------------
// トークンの先回り更新と、失効時の自動復帰(#96 仕様書 §3-4・§3-5)
//   GIS はユーザー操作の外からのトークン取得をポップアップブロックで
//   落とすため、更新は必ず「操作のついで」に行う。ハンドラから
//   requestAccessToken までネットワーク待ちを挟んではならない。
// -------------------------------------------------------------

/** 失効の書き込み失敗を、警告せず「次のユーザー操作での取り直し」に賭けている状態 */
let awaitingGestureRenewal = false;
/** 取り直し・自動復帰の進行中フラグ(多重発火の抑止) */
let renewing = false;
/** 直近の無音取得の失敗時刻。操作のたびに認証画面が瞬くのを避ける */
let renewFailedAt = 0;
const RENEW_RETRY_COOLDOWN_MS = 5 * 60_000;
/** 最後に受け取ったタスク一覧。操作起点の自動復帰(applyConnect)で使う */
let latestTasks: Task[] = [];

/** 取り直し待ちを解いて、保留していたスナップショットを書き直す */
function resumeAfterRenewal(): void {
  renewFailedAt = 0;
  awaitingGestureRenewal = false;
  if (pending) void flush();
}

/**
 * ユーザー操作(pointerdown)のついでにトークンを取り直す。
 *   ・接続中: 残り10分を切っていたら先回りで無音更新(§3-4)
 *   ・未接続で再接続待ち: 起動時の無音復帰が失敗した後なら、繋ぎ直しを試す
 * keydown は使わない(タイプ中に認証画面が瞬くのを避ける。仕様書 §3-4)。
 */
function maybeRenewOnGesture(): void {
  if (current.id !== "gdrive") return;
  if (renewing || Date.now() - renewFailedAt < RENEW_RETRY_COOLDOWN_MS) return;

  if (state.connected) {
    if (!gdriveTarget.needsTokenRenewal()) {
      // 別タブが取り直してくれた等で、既に有効なら賭けを解くだけでよい
      if (awaitingGestureRenewal) resumeAfterRenewal();
      return;
    }
    renewing = true;
    // ここは await しない(ハンドラを同期で抜けてポップアップの時間窓を守る)
    void gdriveTarget.renewTokenSilently().then((ok) => {
      renewing = false;
      if (ok) {
        resumeAfterRenewal();
      } else {
        renewFailedAt = Date.now();
        if (awaitingGestureRenewal) {
          // 賭けに負けた。ここで初めて「人の操作でしか直らない」と確定する(§3-5)
          awaitingGestureRenewal = false;
          reportProblem("バックアップ先の権限が切れています。💾メニューから再接続してください", {
            needsReconnect: true,
          });
        }
      }
    });
    return;
  }

  // 起動時の無音復帰がポップアップブロックで失敗していた場合、
  // 操作のついでなら通る。成功すれば警告バナーも自然に消える
  if (!state.needsReconnect) return;
  renewing = true;
  void gdriveTarget
    .restore()
    .then(async (r) => {
      if (r.ok) {
        await applyConnect(r, latestTasks);
        renewFailedAt = 0;
      } else {
        renewFailedAt = Date.now();
      }
    })
    .finally(() => {
      renewing = false;
    });
}

if (typeof window !== "undefined") {
  document.addEventListener("pointerdown", maybeRenewOnGesture, true);
}

// -------------------------------------------------------------
// 手番(#91)
//   Drive 保存先でのみ提供する。FSA(ローカル同期フォルダ)は同期遅延が
//   分単位あり、競合時に同期クライアントが別名コピーを作るため、
//   手番ファイルの一意性が保証できない(仕様書 §8)。
// -------------------------------------------------------------

/** 手番制を使える状況か(Drive に接続済み、かつ設定がON) */
export function batonAvailable(): boolean {
  return state.connected && current.id === "gdrive";
}

function drive(): GdriveBackupTarget {
  return gdriveTarget;
}

/**
 * 手番ファイルを読んで立場を更新する。起動時・タブ復帰時・設定変更時に呼ぶ。
 * **読めなかったときはキャッシュを保つ。** ここで読み取り専用に落とすと、
 * 圏外のスマートフォンで打刻できなくなる(仕様書 §4.8)。
 */
export async function refreshBaton(): Promise<void> {
  if (!getBatonState().enabled || !batonAvailable()) return;
  setBatonState({ checking: true });
  try {
    const owner = await drive().readOwner();
    const role = resolveRole(owner, deviceId());
    const ownerName = owner?.deviceName ?? "";
    cacheRole(role, ownerName);
    if (role === "guest") {
      // バナーに出す判断材料。取れなくても奪取は妨げない
      const mirror = await drive().readMirror().catch(() => null);
      let count: number | null = null;
      if (mirror) {
        try {
          const parsed = JSON.parse(mirror.text);
          if (Array.isArray(parsed)) count = parsed.length;
        } catch {
          /* 壊れていれば件数は不明のまま */
        }
      }
      setBatonState({
        role,
        ownerName,
        ownerBackupAt: mirror?.modifiedTime ?? "",
        ownerCount: count,
      });
    } else {
      setBatonState({ role, ownerName, ownerBackupAt: "", ownerCount: null });
    }
  } catch (e) {
    console.error("手番の確認に失敗しました", e); // キャッシュを保つ
  } finally {
    setBatonState({ checking: false });
  }
}

/** このグループのフォルダにまだ何も無いか(#91 §4.0b の確認に使う) */
export async function batonGroupIsEmpty(): Promise<boolean> {
  if (!batonAvailable()) return false;
  return await drive().isEmptyGroup();
}

/** 接続中のフォルダID。2台が同じデータを見ているかの確認用(#91 §4.0a) */
export function backupFolderId(): string {
  return current.id === "gdrive" ? gdriveTarget.folderIdForDisplay : "";
}

/** この端末を手番にする(手番ファイルを書く) */
export async function claimBaton(deviceName: string): Promise<void> {
  await drive().writeOwner({
    deviceId: deviceId(),
    deviceName,
    since: new Date().toISOString(),
  });
  cacheRole("owner", deviceName);
  setBatonState({ role: "owner", ownerName: deviceName, ownerBackupAt: "", ownerCount: null });
}

/**
 * 手元のデータを保ったまま手番を取る(#109 §4.3)。
 *
 * 手順を守ること。**退避 → 手番 → 比較元の更新** の順で、途中を飛ばさない。
 *   1. いまのミラーを「引継前」として退避する。これを書かずに手番を取ると、
 *      次のバックアップで相手のバックアップ済みの編集が消え、戻す手段が無くなる。
 *      日次コピーは同じ日なら同名で上書きされるため、当日の事故は日次では救えない
 *   2. 手番ファイルを自分にする
 *   3. サニティガードの比較元を手元の件数へ合わせる。ここを忘れると、直後の
 *      バックアップが「急減」と判定されて止まり、引き継いだのに控えが取れなくなる
 *
 * 退避に失敗しても**操作は止めない**。止めると圏外や権限切れで永久に引き継げず、
 * #84 の閉じ込めを繰り返す。失敗は戻り値で伝え、続けるかは呼び出し側(人)が決める。
 */
export async function claimBatonKeepingLocal(
  deviceName: string,
  localCount: number
): Promise<void> {
  await claimBaton(deviceName);
  // 手元の件数を比較元にする。これ以降のガードは「手元からの増減」で判定される
  lastBackedUpCount.set(current.id, localCount);
}

/**
 * ミラーの中身を読む(見るだけ用。#109 §4.2)。手元には一切触れない。
 * readEntry("mirror") と違い、事前に readMirror() を通していなくても使える。
 */
export async function readMirrorText(): Promise<{ text: string; modifiedTime: string }> {
  const m = await drive().readMirror();
  if (!m) throw new Error("読み込めるデータがありません");
  return m;
}

/**
 * 「手元のまま引き継ぐ」の前に、いまのミラーを退避する(#109 §4.3 手順1)。
 * 成功したらファイル名、退避するものが無ければ空文字を返す。失敗は投げる。
 */
export async function snapshotMirrorBeforeHandover(): Promise<string> {
  return await drive().snapshotMirror(deviceId(), rescueStamp(new Date()));
}

/** 退避・救出ファイルの一覧(#109 §4.4)。復元ダイアログで日次と分けて出す */
export async function listSideFiles(): Promise<SideEntry[]> {
  // ここでも黙って空を返さない(#124 C)。Drive 以外の保存先では救出ファイルの
  // 考え方自体が無いので、「無い」ではなく「この保存先では出せない」と伝える。
  if (!batonAvailable()) {
    throw new Error(
      "退避・救出の一覧は Google ドライブへ接続しているときだけ出せます(💾メニューから接続してください)"
    );
  }
  return await drive().listSideFiles();
}

/** 手番を手放す。他端末は奪取できるので必須ではないが、明示的に譲れるようにする */
export async function releaseBaton(): Promise<void> {
  await drive().clearOwner();
  cacheRole("unset", "");
  setBatonState({ role: "unset", ownerName: "" });
}

/** 手番を持つ端末が端末名を変えたら、手番ファイルの表示名も直す(#91 §4.2) */
export async function syncBatonDeviceName(deviceName: string): Promise<void> {
  if (!getBatonState().enabled || !batonAvailable()) return;
  if (getBatonState().role !== "owner") return;
  const owner = await drive().readOwner();
  if (!owner || owner.deviceId !== deviceId()) return;
  await drive().writeOwner({ ...owner, deviceName });
  cacheRole("owner", deviceName);
  setBatonState({ ownerName: deviceName });
}

export interface TakeoverPlan {
  /** 読み込む中身(タスクの配列のJSON) */
  text: string;
  /** 読み込むと何件になるか */
  count: number;
  /** 手元の件数 */
  currentCount: number;
  /** サニティガードの理由。空なら問題なし */
  guard: string;
  /** 最終バックアップが古いときの警告。空なら問題なし */
  stale: string;
  modifiedTime: string;
}

/**
 * 奪取の下調べ。**置換の前に**サニティガードを通すのがここ(#91 §4.7)。
 * guardReason は書き込み側にしか掛かっていないため、読み込み側にも掛けないと
 * 「壊れた控えで手元を先に潰す」が起きる。
 */
export async function planTakeover(currentCount: number): Promise<TakeoverPlan> {
  const mirror = await drive().readMirror();
  if (!mirror) throw new Error("読み込めるデータがありません");
  const parsed = JSON.parse(mirror.text);
  if (!Array.isArray(parsed)) throw new Error("控えの形式が不正です");
  const s = getBatonState();
  return {
    text: mirror.text,
    count: parsed.length,
    currentCount,
    guard: guardReason(parsed.length, currentCount),
    stale: staleWarning(mirror.modifiedTime, Date.now(), s.ownerName),
    modifiedTime: mirror.modifiedTime,
  };
}
