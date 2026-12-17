import { describe, it, expect } from "vitest";
import { isSaveKey, quickBackupBlockReason, quickBackupMessage } from "./quickBackup";

const k = (key: string, m: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...m,
});

describe("isSaveKey", () => {
  it("Ctrl+S / ⌘S / 大文字", () => {
    expect(isSaveKey(k("s", { ctrlKey: true }))).toBe(true);
    expect(isSaveKey(k("s", { metaKey: true }))).toBe(true);
    expect(isSaveKey(k("S", { ctrlKey: true }))).toBe(true);
  });
  it("修飾なし・Shift/Alt 付き・他のキーは対象外", () => {
    expect(isSaveKey(k("s"))).toBe(false);
    expect(isSaveKey(k("s", { ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(isSaveKey(k("s", { ctrlKey: true, altKey: true }))).toBe(false);
    expect(isSaveKey(k("d", { ctrlKey: true }))).toBe(false);
  });
});

describe("quickBackupBlockReason", () => {
  const ok = { viewing: false, batonGuest: false, isPrimary: true, connected: true };
  it("書けるなら null", () => {
    expect(quickBackupBlockReason(ok)).toBeNull();
  });
  it("閲覧中・手番なし・読み取り専用の窓・未接続はそれぞれ止める", () => {
    expect(quickBackupBlockReason({ ...ok, viewing: true })).toMatch("Drive の内容を見ている");
    expect(quickBackupBlockReason({ ...ok, batonGuest: true })).toMatch("この端末は読み取り専用");
    expect(quickBackupBlockReason({ ...ok, isPrimary: false })).toMatch("この窓は読み取り専用");
    expect(quickBackupBlockReason({ ...ok, connected: false })).toMatch("未接続");
  });
  it("閲覧中が最優先(未接続でも閲覧中の案内)", () => {
    expect(quickBackupBlockReason({ viewing: true, batonGuest: true, isPrimary: false, connected: false })).toMatch(
      "Drive の内容を見ている"
    );
  });
});

describe("quickBackupMessage", () => {
  it("成功は件数付き", () => {
    expect(quickBackupMessage({ kind: "ok", count: 12 })).toBe("バックアップしました(12件)");
  });
  it("保留は理由と強制の出口を案内", () => {
    const m = quickBackupMessage({ kind: "guarded", reason: "100件→49件と急減したため、保留しました" });
    expect(m).toMatch("100件→49件");
    expect(m).toMatch("今すぐバックアップ");
  });
  it("未接続・失敗", () => {
    expect(quickBackupMessage({ kind: "notConnected" })).toMatch("未接続");
    expect(quickBackupMessage({ kind: "failed", problem: "書けませんでした" })).toBe("⚠ 書けませんでした");
  });
});
