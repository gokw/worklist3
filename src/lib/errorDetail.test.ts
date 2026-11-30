// ==============================================================
// 段階付きの失敗理由(#140)
//   「圧縮で落ちたのか、書き込みで落ちたのか」を画面で区別できることを守る。
// ==============================================================
import { describe, it, expect } from "vitest";
import { StagedError, staged } from "./errorDetail";
import { writeFailureMessage } from "./backup";

describe("staged", () => {
  it("成功したら値をそのまま返す", async () => {
    expect(await staged("圧縮", async () => 42)).toBe(42);
  });

  it("落ちたら段階名を前に付け、DOMException の種類を残す", async () => {
    const run = staged("worklist3.json.gz の確定", async () => {
      throw new DOMException("not found", "NotFoundError");
    });
    await expect(run).rejects.toBeInstanceOf(StagedError);
    await expect(run).rejects.toThrow("worklist3.json.gz の確定: NotFoundError: not found");
  });

  it("元の例外は cause に残す", async () => {
    const original = new DOMException("x", "AbortError");
    const e = await staged("圧縮", async () => {
      throw original;
    }).catch((x: unknown) => x);
    expect((e as Error).cause).toBe(original);
  });

  it("入れ子にしても、外側から順に段階が並ぶ", async () => {
    const e = await staged("外", () =>
      staged("内", async () => {
        throw new Error("理由");
      })
    ).catch((x: unknown) => x);
    expect((e as Error).message).toBe("外: 内: 理由");
  });

  it("画面の表示文では、writeBackup の段階のあとに保存先の段階が続く", async () => {
    const e = await staged("圧縮", async () => {
      throw new Error("圧縮した控えを展開できませんでした");
    }).catch((x: unknown) => x);
    expect(writeFailureMessage("最新の控え", e)).toBe(
      "バックアップの書き込みに失敗しました(最新の控え: 圧縮: 圧縮した控えを展開できませんでした)"
    );
  });
});
