// ==============================================================
// ツールバーのピン留め(#149)のテスト
// ==============================================================
import { describe, it, expect } from "vitest";
import { DEFAULT_PINNED, normalizePinned, parsePinned, togglePinned } from "./toolbarPins";

describe("parsePinned", () => {
  it("未設定なら既定(カレンダーだけ)", () => {
    expect(parsePinned(null)).toEqual(["calendar"]);
    expect(DEFAULT_PINNED).toEqual(["calendar"]);
  });
  it("壊れた値・配列でない値は既定に戻す", () => {
    expect(parsePinned("{")).toEqual(["calendar"]);
    expect(parsePinned('"calendar"')).toEqual(["calendar"]);
    expect(parsePinned("null")).toEqual(["calendar"]);
  });
  it("空配列は「全部しまう」選択として尊重する", () => {
    expect(parsePinned("[]")).toEqual([]);
  });
  it("未知の ID(保存・常時表示の項目を含む)は無視する", () => {
    expect(parsePinned('["save","add","delete",1,"location"]')).toEqual(["delete"]);
  });
});

describe("normalizePinned", () => {
  it("保存順ではなく決まった順に並べ、重複を落とす", () => {
    expect(normalizePinned(["delete", "clipboard", "delete", "calendar"])).toEqual([
      "clipboard",
      "calendar",
      "delete",
    ]);
  });
});

describe("togglePinned", () => {
  it("外すと消え、付けると決まった位置に入る", () => {
    expect(togglePinned(["calendar"], "calendar")).toEqual([]);
    expect(togglePinned(["calendar"], "clipboard")).toEqual(["clipboard", "calendar"]);
    expect(togglePinned(["clipboard", "calendar"], "delete")).toEqual(["clipboard", "calendar", "delete"]);
  });
  it("元の配列は変えない", () => {
    const a = ["calendar"] as const;
    togglePinned(a, "random");
    expect(a).toEqual(["calendar"]);
  });
});
