// ==============================================================
// 詳細(編集)画面の日付キーと日付欄の表示(#166)
// ==============================================================
import { addToDate, formatDateJa, parseDateStr } from "./date";

export type DateKeyAction = "prev" | "next" | "today";

/**
 * キー入力 → 日付の動かし方。一覧と同じ Ctrl(⌘)+H=前日 / K=今日 / L=翌日。
 * Shift・Alt が付いているときは対象外(別の操作とぶつけない)。
 */
export function dateKeyAction(e: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): DateKeyAction | undefined {
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return undefined;
  switch (e.key.toLowerCase()) {
    case "h":
      return "prev";
    case "l":
      return "next";
    case "k":
      return "today";
    default:
      return undefined;
  }
}

/** 日付を動かす。空(毎日表示)なら今日を起点にする */
export function shiftDate(
  date: string | undefined,
  action: DateKeyAction,
  today: string
): string {
  if (action === "today") return today;
  return addToDate(date || today, "day", action === "next" ? 1 : -1);
}

/** 今日からの日数(date − today) */
export function daysFrom(today: string, date: string): number {
  return Math.round((parseDateStr(date).getTime() - parseDateStr(today).getTime()) / 86_400_000);
}

/** 今日 / 明日 / 昨日 / N日後 / N日前 */
export function relativeDayLabel(date: string, today: string): string {
  const n = daysFrom(today, date);
  if (n === 0) return "今日";
  if (n === 1) return "明日";
  if (n === -1) return "昨日";
  return n > 0 ? `${n}日後` : `${-n}日前`;
}

/** 日付欄の下の表示。例 "12/17(木)・明日"。空なら undefined */
export function dateHint(date: string | undefined, today: string): string | undefined {
  if (!date) return undefined;
  return `${formatDateJa(date)}・${relativeDayLabel(date, today)}`;
}
