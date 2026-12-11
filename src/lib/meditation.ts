// ==============================================================
// 瞑想の記録(Issue #160)
//   記録がメイン。スタートからタップまでを、個人・カテゴリ「瞑想」のタスクとして残す。
//
//   ・経過時間はタイマーの回数ではなく「開始時刻との差」で数える。
//     画面の更新が遅れても、アプリが閉じて開き直しても、ずれない
//   ・瞑想は最大30分。30分を超えてから終えたら「終わらせ忘れ」とみなし、
//     終了は開始+30分、タスク名に印を付けて記録する(実際の経過はメモ)
//   ・瞑想中の状態(開始時刻と設定)は localStorage に置き、落ちても復帰できるようにする
//   ・書き込めない間に終えた記録は「未保存」として取っておき、書けるようになったら保存する
//
//   ここはブラウザAPIに触らない純粋関数だけ。振動・音・Wake Lock・位置は画面側。
// ==============================================================
import type { Task } from "../types";
import { toDateStr } from "./date";
import { type GeoPoint, locationFields } from "./geo";
import { createTask } from "./logic";

export const MEDITATION_CATEGORY = "瞑想";
export const MEDITATION_TITLE = "瞑想";
/** 30分を超えてから終えたときのタスク名(終わらせ忘れの印) */
export const OVERDUE_TITLE = "瞑想(終了忘れ・30分で記録)";
/**
 * 瞑想を終えた時点で位置がまだ取れていなかったときの理由。
 * 終了画面を開いている間に取れたら、この印を見て記録に追記する。閉じたらこのまま残る
 */
export const GEO_PENDING_REASON = "瞑想の終了までに取得できず";
/** タイトルを追記するときの区切り(全角コロン) */
export const TITLE_SEPARATOR = "：";

/** 瞑想の最大(分)。目標時間の上限も兼ねる */
export const MAX_MIN = 30;
export const MAX_MS = MAX_MIN * 60_000;
/** 開始直後にタップを受け付けない時間(置くときの指の触れ対策) */
export const TAP_GUARD_MS = 3000;
/** 目標時間のよく使う値(分) */
export const TARGET_PRESETS = [0, 1, 2, 3, 5, 7, 10, 15] as const;

/** 開始画面の設定(前回の値を覚える) */
export interface MeditationSettings {
  /** 目標時間(分)。0 = 目標なし */
  targetMin: number;
  /** 目標時間に音も鳴らすか */
  sound: boolean;
}

export const DEFAULT_SETTINGS: MeditationSettings = { targetMin: 0, sound: false };

/** 瞑想中の状態。localStorage に置く */
export interface MeditationSession extends MeditationSettings {
  /** 開始時刻(エポックミリ秒) */
  startedAt: number;
}

/** 目標時間を 0〜30 の整数にそろえる */
export function clampTarget(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return 0;
  return Math.min(MAX_MIN, Math.max(0, Math.floor(v)));
}

export function elapsedMs(s: MeditationSession, now: number): number {
  return Math.max(0, now - s.startedAt);
}

/** 目標時間に達したか(目標なしなら常に false) */
export function targetReached(s: MeditationSession, now: number): boolean {
  return s.targetMin > 0 && elapsedMs(s, now) >= s.targetMin * 60_000;
}

/** タップで終えてよいか(開始直後の3秒は受け付けない) */
export function canEndByTap(s: MeditationSession, now: number): boolean {
  return elapsedMs(s, now) >= TAP_GUARD_MS;
}

/** 30分を超えたか(終わらせ忘れ) */
export function isOverdue(s: MeditationSession, now: number): boolean {
  return elapsedMs(s, now) > MAX_MS;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** 瞑想中の表示。「12:34」、1時間以上は「1:02:03」 */
export function formatClock(ms: number): string {
  const total = Math.floor(Math.max(0, ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(sec)}` : `${m}:${pad2(sec)}`;
}

/** 日本語の長さ。「34秒」「12分34秒」「2時間14分」 */
export function formatDurationJa(ms: number): string {
  const total = Math.floor(Math.max(0, ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  if (h > 0) return m > 0 ? `${h}時間${m}分` : `${h}時間`;
  if (m > 0) return sec > 0 ? `${m}分${sec}秒` : `${m}分`;
  return `${sec}秒`;
}

/** エポックミリ秒 → 端末の時刻の HH:MM */
export function hhmmOf(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 記録に使う終了時刻。30分を超えていたら開始+30分 */
export function effectiveEndAt(s: MeditationSession, endAt: number): number {
  return isOverdue(s, endAt) ? s.startedAt + MAX_MS : Math.max(endAt, s.startedAt);
}

/** メモ1行目。正確な長さと目標(終わらせ忘れなら実際の経過も) */
export function durationMemo(s: MeditationSession, endAt: number): string {
  const actual = elapsedMs(s, endAt);
  if (isOverdue(s, endAt)) {
    return `瞑想 ${MAX_MIN}分(終了忘れ。実際の経過 ${formatDurationJa(actual)})`;
  }
  const len = `瞑想 ${formatDurationJa(actual)}`;
  if (s.targetMin <= 0) return len;
  return `${len}(目標 ${s.targetMin}分${targetReached(s, endAt) ? "・達成" : ""})`;
}

export interface RecordInput {
  session: MeditationSession;
  /** 終えた時刻(エポックミリ秒) */
  endAt: number;
  /** 位置。取れていなければ null */
  point: GeoPoint | null;
  /** 位置が無い理由(メモに残す) */
  geoReason?: string;
}

/**
 * 記録するタスクを組み立てる。
 * 個人・カテゴリ「瞑想」固定。日付は開始した日。メモは 1行目=長さ、2行目=位置。
 */
export function buildMeditationTask({ session, endAt, point, geoReason }: RecordInput): Task {
  const overdue = isOverdue(session, endAt);
  const { memo, links } = locationFields(point, geoReason);
  return createTask({
    title: overdue ? OVERDUE_TITLE : MEDITATION_TITLE,
    scope: "personal",
    category: MEDITATION_CATEGORY,
    date: toDateStr(new Date(session.startedAt)),
    actStart: hhmmOf(session.startedAt),
    actEnd: hhmmOf(effectiveEndAt(session, endAt)),
    memos: [durationMemo(session, endAt), memo, ""],
    links,
  });
}

/** 記録のタスク名から、追記の土台(ふつう/終わらせ忘れ)を取り出す */
export function baseTitleOf(title: string): string {
  return title.startsWith(OVERDUE_TITLE) ? OVERDUE_TITLE : MEDITATION_TITLE;
}

/** タスク名から追記部分だけを取り出す(終了画面の入力欄の初期値) */
export function suffixOf(title: string): string {
  const base = baseTitleOf(title);
  return title.startsWith(base + TITLE_SEPARATOR) ? title.slice(base.length + 1) : "";
}

// 入力の頭に打たれた「瞑想：」「瞑想(終了忘れ…)：」「瞑想:」を落とす(何回打っても)
const TYPED_PREFIX = /^\s*瞑想(?:\(終了忘れ・30分で記録\))?\s*[：:]\s*/;

/**
 * 追記したタスク名を作る。前後の空白は落とし、空なら土台のまま。
 * 「瞑想：」まで打ってしまっても二重にしない。
 */
export function applyTitleSuffix(base: string, input: string): string {
  let s = input;
  while (TYPED_PREFIX.test(s)) s = s.replace(TYPED_PREFIX, "");
  s = s.trim();
  return s ? `${base}${TITLE_SEPARATOR}${s}` : base;
}

/** 記録に位置を後から付ける(終了画面を開いている間に取れたとき) */
export function withPoint(task: Task, point: GeoPoint | null, geoReason?: string): Task {
  const { memo, links } = locationFields(point, geoReason);
  return { ...task, memos: [task.memos[0] ?? "", memo, task.memos[2] ?? ""], links };
}

// ---------- 保存(localStorage の文字列 ⇔ 値)。壊れた値は捨てる ----------

export const SESSION_KEY = "worklist3.meditation.session.v1";
export const SETTINGS_KEY = "worklist3.meditation.settings.v1";
export const PENDING_KEY = "worklist3.meditation.pending.v1";

function parseJson(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function parseSettings(raw: string | null): MeditationSettings {
  const v = parseJson(raw) as Partial<MeditationSettings> | null;
  if (!v || typeof v !== "object") return { ...DEFAULT_SETTINGS };
  return { targetMin: clampTarget(v.targetMin), sound: v.sound === true };
}

export function parseSession(raw: string | null): MeditationSession | null {
  const v = parseJson(raw) as Partial<MeditationSession> | null;
  if (!v || typeof v !== "object") return null;
  if (typeof v.startedAt !== "number" || !Number.isFinite(v.startedAt) || v.startedAt <= 0) return null;
  return { startedAt: v.startedAt, targetMin: clampTarget(v.targetMin), sound: v.sound === true };
}

/** 未保存の記録(書き込めない間に終えたもの) */
export function parsePending(raw: string | null): Task[] {
  const v = parseJson(raw);
  if (!Array.isArray(v)) return [];
  return v.filter(
    (t): t is Task =>
      !!t && typeof t === "object" && typeof t.id === "string" && typeof t.title === "string"
  );
}
