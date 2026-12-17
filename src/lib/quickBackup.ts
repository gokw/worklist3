// ==============================================================
// Ctrl+S(#170)の判定と案内文
//   一覧では「安全装置(サニティガード)付きの即時バックアップ」、
//   詳細画面では「タスクの保存」、ほかのダイアログでは何もしない。
// ==============================================================
import type { GuardedBackupResult } from "./backup";

/** Ctrl(⌘)+S か。Shift・Alt 付きは対象外 */
export function isSaveKey(e: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): boolean {
  return (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s";
}

/**
 * 書く前に止める理由(書けるなら null)。古い内容・他人の内容で控えを上書きしないため。
 * 順序: 閲覧中 → 手番なし → 読み取り専用の窓 → 未接続
 */
export function quickBackupBlockReason(p: {
  viewing: boolean;
  batonGuest: boolean;
  isPrimary: boolean;
  connected: boolean;
}): string | null {
  if (p.viewing)
    return "いまは Drive の内容を見ているだけです。先に〔自分のデータに戻す〕を押してください";
  if (p.batonGuest)
    return "この端末は読み取り専用なので、バックアップは書きません(更新側の端末で書かれます)";
  if (!p.isPrimary)
    return "この窓は読み取り専用なので、バックアップは書きません(編集中の窓で Ctrl+S を押してください)";
  if (!p.connected) return "バックアップ先が未接続です(💾メニューから接続)";
  return null;
}

/** 結果 → トーストの文 */
export function quickBackupMessage(r: GuardedBackupResult): string {
  switch (r.kind) {
    case "ok":
      return `バックアップしました(${r.count}件)`;
    case "notConnected":
      return "バックアップ先が未接続です(💾メニューから接続)";
    case "guarded":
      return `⚠ ${r.reason}。強制的に上書きするときは💾メニューの〔今すぐバックアップ〕`;
    case "failed":
      return `⚠ ${r.problem}`;
  }
}
