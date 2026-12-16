import { describe, it, expect } from "vitest";
import { needsResync, readTimeText, sanitizeTimeText, timeToDigits } from "./timeField";

describe("sanitizeTimeText", () => {
  it("数字だけ・最大4桁", () => {
    expect(sanitizeTimeText("09:30")).toBe("0930");
    expect(sanitizeTimeText("12345")).toBe("1234");
    expect(sanitizeTimeText("ab")).toBe("");
  });
});

describe("readTimeText", () => {
  it("空", () => {
    expect(readTimeText("")).toEqual({ kind: "empty" });
  });
  it("4桁・3桁は時刻になる", () => {
    expect(readTimeText("0930")).toEqual({ kind: "valid", value: "09:30" });
    expect(readTimeText("930")).toEqual({ kind: "valid", value: "09:30" });
    expect(readTimeText("2359")).toEqual({ kind: "valid", value: "23:59" });
    expect(readTimeText("0000")).toEqual({ kind: "valid", value: "00:00" });
  });
  it("ありえない時刻・桁不足は不正", () => {
    for (const t of ["2500", "0960", "1", "12", "093"]) {
      expect(readTimeText(t)).toEqual({ kind: "invalid" });
    }
  });
});

describe("timeToDigits", () => {
  it("HH:MM → 4桁、未設定は空", () => {
    expect(timeToDigits("09:30")).toBe("0930");
    expect(timeToDigits(undefined)).toBe("");
  });
});

describe("needsResync", () => {
  it("同じ値を表しているなら書き換えない(打っている途中の 930)", () => {
    expect(needsResync("930", "09:30")).toBe(false);
    expect(needsResync("0930", "09:30")).toBe(false);
    expect(needsResync("", undefined)).toBe(false);
  });
  it("外から違う値が入ったら書き換える", () => {
    expect(needsResync("0930", "10:00")).toBe(true);
    expect(needsResync("", "10:00")).toBe(true);
    expect(needsResync("0930", undefined)).toBe(true);
  });
  it("不正な入力中は書き換えない", () => {
    expect(needsResync("25", "09:30")).toBe(false);
  });
});
