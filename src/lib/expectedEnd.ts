import type { Task } from "../types";
import { minToHHMM } from "./date";
import { runningRemainMin } from "./logic";

/**
 * 合計の行の「残り」と「終了予定」(#164)。
 *
 * 残りは「終了済み=0、実行中=見積−経過(0未満は0)、それ以外=見積」。
 * 実行中のタスクを見積まるごと数えると、動かしている間ずっと終了予定が
 * 実際より遅く出るため、実行中バナー(#68)と同じく経過分を引く。
 */
export function remainMinAt(task: Task, nowMin: number): number {
  if (task.actEnd) return 0;
  const running = runningRemainMin(task, nowMin);
  if (running === undefined) return task.estimateMin;
  return Math.max(0, running);
}

/** 表示中タスクの残りの合計(分) */
export function totalRemainAt(tasks: Task[], nowMin: number): number {
  return tasks.reduce((s, t) => s + remainMinAt(t, nowMin), 0);
}

/**
 * 終了予定 = 現在時刻 + 残りの合計。表示用の文字列で返す。
 *   当日中  → "18:40"
 *   翌日    → "翌 01:10"
 *   2日以上 → "2日後 09:00"
 *   残り0  → undefined(表示側で「―」)
 * 予定の間の空き時間は考えない(見積を足すだけ)。
 */
export function expectedEndLabel(totalRemain: number, nowMin: number): string | undefined {
  if (totalRemain <= 0) return undefined;
  const end = nowMin + totalRemain;
  const days = Math.floor(end / 1440);
  const hhmm = minToHHMM(end);
  if (days === 0) return hhmm;
  if (days === 1) return `翌 ${hhmm}`;
  return `${days}日後 ${hhmm}`;
}

/**
 * 終了予定を出すか。「今日」ビューで今日を表示していて、全期間検索(#155)でないときだけ。
 * 別の日を見ているときは、現在時刻から足す計算に意味がないので出さない。
 */
export function showsExpectedEnd(p: {
  viewMode: string;
  selectedDate: string;
  today: string;
  searchAll: boolean;
}): boolean {
  return p.viewMode === "today" && p.selectedDate === p.today && !p.searchAll;
}

/** Date から「その日の0時からの分」 */
export function minutesOfDay(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}
