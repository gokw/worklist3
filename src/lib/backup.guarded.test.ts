// ==============================================================
// Ctrl+S の即時バックアップ(#170)は、サニティガードを効かせたまま書く
//
//   💾メニューの〔今すぐバックアップ〕(backupNow)はガードを無視して強制的に
//   上書きする。Ctrl+S は反射的に押されがちなので、壊れた直後の1回で
//   控え(今日の日次を含む)を潰さないよう、ガードで止まることを固定する。
//   「書いたかどうか」は Drive への書き込み要求(POST/PATCH)の有無で観測する。
// ==============================================================
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Task } from "../types";

const SCOPE = "https://www.googleapis.com/auth/drive.file";
const MIRROR_COUNT = 10;

let writes: string[];

const tasksOf = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `t${i}`, title: `T${i}` }) as unknown as Task);

beforeEach(() => {
  vi.resetModules();
  writes = [];
  const data = new Map<string, string>([
    ["worklist3.backup.target", "gdrive"],
    ["worklist3.gdrive.clientId", "test-client-id"],
    ["worklist3.gdrive.group", "private"],
    [
      "worklist3.gauth." + SCOPE,
      JSON.stringify({ token: "tok", expiresAt: Date.now() + 3_600_000, scopes: [SCOPE] }),
    ],
  ]);
  (globalThis as unknown as { localStorage: unknown }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
  (globalThis as unknown as { window: unknown }).window = {
    setTimeout: (f: () => void, ms: number) => setTimeout(f, ms),
    clearTimeout: (id: number) => clearTimeout(id),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  (globalThis as unknown as { document: unknown }).document = {
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  (globalThis as unknown as { fetch: unknown }).fetch = async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const q = decodeURIComponent(url);
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    if (method !== "GET") {
      writes.push(`${method} ${q}`);
      return json({ id: "new-file" });
    }
    if (q.includes("google-apps.folder")) return json({ files: [{ id: "folder" }] });
    // 最新の控え(ミラー)は10件ある
    if (q.includes("/files/mirror-id") && q.includes("alt=media"))
      return new Response(JSON.stringify(tasksOf(MIRROR_COUNT)), { status: 200 });
    if (q.includes("name='worklist3-private.json'")) return json({ files: [{ id: "mirror-id" }] });
    return json({ files: [] });
  };
});

afterEach(() => {
  delete (globalThis as unknown as { localStorage?: unknown }).localStorage;
  delete (globalThis as unknown as { fetch?: unknown }).fetch;
  delete (globalThis as unknown as { window?: unknown }).window;
  delete (globalThis as unknown as { document?: unknown }).document;
});

async function connected() {
  const backup = await import("./backup");
  await backup.restoreBackupDir([]);
  expect(backup.getBackupState().connected).toBe(true);
  writes = []; // 接続時の書き込みは数えない
  return backup;
}

describe("backupWithGuard(Ctrl+S。#170)", () => {
  it("急減(10件→3件)なら書かずに保留を返す", async () => {
    const { backupWithGuard } = await connected();
    const r = await backupWithGuard(tasksOf(3));
    expect(r.kind).toBe("guarded");
    expect(writes).toEqual([]);
  });

  it("0件なら書かずに保留を返す", async () => {
    const { backupWithGuard } = await connected();
    const r = await backupWithGuard([]);
    expect(r.kind).toBe("guarded");
    expect(writes).toEqual([]);
  });

  it("ふつうの増減なら書いて件数を返す", async () => {
    const { backupWithGuard } = await connected();
    const r = await backupWithGuard(tasksOf(9));
    expect(r).toEqual({ kind: "ok", count: 9 });
    expect(writes.length).toBeGreaterThan(0);
  });

  it("比較: 〔今すぐバックアップ〕は急減でも強制的に書く(従来どおり)", async () => {
    const { backupNow } = await connected();
    await backupNow(tasksOf(3));
    expect(writes.length).toBeGreaterThan(0);
  });

  it("未接続なら notConnected", async () => {
    const { backupWithGuard } = await import("./backup");
    expect(await backupWithGuard(tasksOf(5))).toEqual({ kind: "notConnected" });
  });
});
