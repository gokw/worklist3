import { describe, it, expect } from "vitest";
import { dateHint, dateKeyAction, daysFrom, relativeDayLabel, shiftDate } from "./formDate";

const key = (k: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

describe("dateKeyAction", () => {
  it("Ctrl+H/K/L", () => {
    expect(dateKeyAction(key("h", { ctrlKey: true }))).toBe("prev");
    expect(dateKeyAction(key("k", { ctrlKey: true }))).toBe("today");
    expect(dateKeyAction(key("l", { ctrlKey: true }))).toBe("next");
  });
  it("⌘ でも効く・大文字でも効く", () => {
    expect(dateKeyAction(key("L", { metaKey: true }))).toBe("next");
  });
  it("修飾なし・Shift/Alt 付き・他のキーは対象外", () => {
    expect(dateKeyAction(key("l"))).toBeUndefined();
    expect(dateKeyAction(key("l", { ctrlKey: true, shiftKey: true }))).toBeUndefined();
    expect(dateKeyAction(key("l", { ctrlKey: true, altKey: true }))).toBeUndefined();
    expect(dateKeyAction(key("j", { ctrlKey: true }))).toBeUndefined();
    expect(dateKeyAction(key("Enter", { ctrlKey: true }))).toBeUndefined();
  });
});

describe("shiftDate", () => {
  const today = "2026-12-16";
  it("前日・翌日・今日", () => {
    expect(shiftDate("2026-12-20", "prev", today)).toBe("2026-12-19");
    expect(shiftDate("2026-12-20", "next", today)).toBe("2026-12-21");
    expect(shiftDate("2026-12-20", "today", today)).toBe(today);
  });
  it("月末・年末をまたぐ", () => {
    expect(shiftDate("2026-11-30", "next", today)).toBe("2026-12-01");
    expect(shiftDate("2026-12-31", "next", today)).toBe("2027-01-01");
    expect(shiftDate("2027-01-01", "prev", today)).toBe("2026-12-31");
    expect(shiftDate("2028-02-28", "next", today)).toBe("2028-02-29");
    expect(shiftDate("2026-03-01", "prev", today)).toBe("2026-02-28");
  });
  it("空なら今日を起点にする", () => {
    expect(shiftDate(undefined, "next", today)).toBe("2026-12-17");
    expect(shiftDate(undefined, "prev", today)).toBe("2026-12-15");
    expect(shiftDate(undefined, "today", today)).toBe(today);
  });
});

describe("relativeDayLabel / daysFrom", () => {
  const today = "2026-12-30";
  it("今日・明日・昨日", () => {
    expect(relativeDayLabel("2026-12-30", today)).toBe("今日");
    expect(relativeDayLabel("2026-12-31", today)).toBe("明日");
    expect(relativeDayLabel("2026-12-29", today)).toBe("昨日");
  });
  it("N日後・N日前(年をまたいでも数える)", () => {
    expect(relativeDayLabel("2027-01-02", today)).toBe("3日後");
    expect(relativeDayLabel("2026-12-20", today)).toBe("10日前");
    expect(daysFrom("2026-03-01", "2026-04-01")).toBe(31);
  });
});

describe("dateHint", () => {
  it("曜日と相対表示", () => {
    expect(dateHint("2026-12-17", "2026-12-16")).toBe("12/17(木)・明日");
  });
  it("空なら undefined", () => {
    expect(dateHint(undefined, "2026-12-16")).toBeUndefined();
  });
});
