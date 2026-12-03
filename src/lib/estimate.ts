// ==============================================================
// 見積時間(分)の入力の正規化(Issue #153)
//   - 入力欄はテキスト。上下ボタンでの調整はしない。
//   - 通すのは半角数字だけ(許可リスト方式)。全角数字 ０-９ は半角へ直して受け付ける。
//     NFKC は使わない(① ² ٣ なども数字へ化けて、意図しない文字が通るため)。
//   - 桁あふれを防ぐため最大4桁(9999分)。
//   - 画面の入力だけでなく、保存データの読み込みや一括追加から入る値も
//     clampEstimate を通して「0以上の整数・上限内」に揃える。
// ==============================================================

/** 見積の最大桁数 */
export const ESTIMATE_MAX_DIGITS = 4;
/** 見積の上限(分) */
export const ESTIMATE_MAX = 10 ** ESTIMATE_MAX_DIGITS - 1;

const FULLWIDTH_ZERO = 0xff10; // "０"

/** 全角数字 ０-９ の10文字だけを半角へ置き換える。他の文字はそのまま */
function toHalfwidthDigits(s: string): string {
  return s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - FULLWIDTH_ZERO + 0x30));
}

/**
 * 入力欄の文字列を、欄に表示してよい文字列へ整える。
 * 半角数字だけを残し、先頭の余分な0を落とし、最大4桁で切る。
 * 例: "１２０分" → "120"、"-5" → "5"、"1e3" → "13"、"00120" → "120"、"12345" → "1234"
 */
export function sanitizeEstimateInput(raw: string): string {
  const digits = toHalfwidthDigits(raw).replace(/[^0-9]/g, "");
  return digits.replace(/^0+(?=\d)/, "").slice(0, ESTIMATE_MAX_DIGITS);
}

/** 入力欄の文字列を見積(分)の数値にする。空欄は 0 */
export function parseEstimateInput(raw: string): number {
  const s = sanitizeEstimateInput(raw);
  return s === "" ? 0 : Number(s);
}

/** 入力欄に出す文字列。0 は空欄(打ち始めに 0 を消さなくて済むように) */
export function formatEstimateInput(min: number): string {
  return min > 0 ? String(min) : "";
}

/** どこから来た値でも「0以上の整数・上限内」に揃える。数値でないものは 0 */
export function clampEstimate(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return 0;
  return Math.min(ESTIMATE_MAX, Math.max(0, Math.floor(v)));
}
