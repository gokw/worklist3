// ==============================================================
// 4桁時刻欄の入力の読み取り(#168)
//   打つたびに判定し、正しい時刻・空になった時点で値として確定させる。
//   (以前はフォーカスが外れたときだけ確定していたため、欄にいるまま
//    Ctrl+Enter で保存すると入力が捨てられていた)
// ==============================================================
import { parseTimeInput } from "./date";

export type TimeText =
  | { kind: "empty" }
  | { kind: "valid"; value: string }
  | { kind: "invalid" };

/** 欄に入れる文字へ整える: 数字だけ・最大4桁 */
export function sanitizeTimeText(raw: string): string {
  return raw.replace(/[^\d]/g, "").slice(0, 4);
}

/** 欄の文字 → 空 / 正しい時刻(HH:MM)/ 不正 */
export function readTimeText(text: string): TimeText {
  if (text === "") return { kind: "empty" };
  const value = parseTimeInput(text);
  return value ? { kind: "valid", value } : { kind: "invalid" };
}

/** 値(HH:MM)→ 欄の表示 "0930"。未設定は "" */
export function timeToDigits(v?: string): string {
  return v ? v.replace(":", "") : "";
}

/**
 * 外から値が変わったとき、欄の表示を書き換えるか。
 * 今の文字が同じ値を表しているなら書き換えない(打っている途中の "930" を "0930" にしない)。
 */
export function needsResync(text: string, value: string | undefined): boolean {
  const r = readTimeText(text);
  if (r.kind === "empty") return value !== undefined;
  if (r.kind === "valid") return r.value !== value;
  return false; // 不正な入力中は、利用者の文字を残す
}
