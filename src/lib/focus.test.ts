// ==============================================================
// 集中表示(#151)で隠すタスクの判定
// ==============================================================
import { describe, it, expect } from "vitest";
import type { Task } from "../types";
import { createTask, isHiddenByFocus } from "./logic";
import { todayStr } from "./date";

const mk = (patch: Partial<Task>): Task => ({ ...createTask({ title: "t" }), ...patch });

function shiftDays(days: number): string {
  const d = new Date(todayStr());
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

describe("isHiddenByFocus", () => {
  it("D・時刻なしのE・待ちは隠す", () => {
    expect(isHiddenByFocus(mk({ importance: "D" }))).toBe(true);
    expect(isHiddenByFocus(mk({ importance: "E" }))).toBe(true);
    expect(isHiddenByFocus(mk({ importance: "B", waiting: true }))).toBe(true);
  });

  it("S/A/B/C の通常タスクは隠さない", () => {
    for (const imp of ["S", "A", "B", "C"] as const) {
      expect(isHiddenByFocus(mk({ importance: imp }))).toBe(false);
    }
  });

  it("時刻ありのEは、その日の予定として残す(#144: Eは最低優先度ではない)", () => {
    expect(isHiddenByFocus(mk({ importance: "E", planStart: "09:00" }))).toBe(false);
  });

  it("時刻ありでもDは隠す(時刻で残すのはEだけ)", () => {
    expect(isHiddenByFocus(mk({ importance: "D", planStart: "09:00" }))).toBe(true);
  });

  it("実行中は隠さない", () => {
    expect(isHiddenByFocus(mk({ importance: "D", actStart: "09:00" }))).toBe(false);
    expect(isHiddenByFocus(mk({ waiting: true, actStart: "09:00" }))).toBe(false);
  });

  it("期限切れ・期限当日は隠さない(待ちの催促忘れを防ぐ)", () => {
    expect(isHiddenByFocus(mk({ waiting: true, deadline: shiftDays(-1) }))).toBe(false);
    expect(isHiddenByFocus(mk({ importance: "D", deadline: todayStr() }))).toBe(false);
  });

  it("期限が先なら隠す", () => {
    expect(isHiddenByFocus(mk({ waiting: true, deadline: shiftDays(3) }))).toBe(true);
  });

  it("完了済みは触らない(「完了:」の絞り込みに任せる)", () => {
    expect(isHiddenByFocus(mk({ importance: "D", actStart: "09:00", actEnd: "10:00" }))).toBe(false);
  });
});
