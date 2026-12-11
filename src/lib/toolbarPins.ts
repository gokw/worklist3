// ==============================================================
// ツールバーのピン留め(#149)
//   右上のアイコンは ☰ メニューにまとめ、ピン留めしたものだけツールバーにも出す。
//   ここは「どれを外に出すか」の判定だけを持つ純粋関数(+localStorage の読み書き)。
//
//   ＋(追加)と 💾(保存)・⚠(バックアップ警告)は常に出すので、ここの対象に入れない。
//   📍(ここにいる記録)はモバイル専用で、モバイルは今回の対象外なのでこれも入れない。
// ==============================================================

/** ☰ に入る項目。並びはこの順で固定(ピン留めした順にはしない) */
export const TOOLBAR_ITEM_IDS = [
  // 作成系
  "clipboard",
  "bulkAdd",
  "random",
  "meditate", // 瞑想の記録(#160)
  // 選択が必要な操作(#43)
  "sequential",
  "bulkEdit",
  "calendar",
  "delete",
] as const;

export type ToolbarItemId = (typeof TOOLBAR_ITEM_IDS)[number];

/** 既定でツールバーに出すもの */
export const DEFAULT_PINNED: readonly ToolbarItemId[] = ["calendar"];

export const LS_TOOLBAR_PINNED = "worklist3.toolbar.pinned";

function isItemId(v: unknown): v is ToolbarItemId {
  return typeof v === "string" && (TOOLBAR_ITEM_IDS as readonly string[]).includes(v);
}

/** 決まった順に並べ、重複と未知の ID を落とす */
export function normalizePinned(ids: readonly unknown[]): ToolbarItemId[] {
  const set = new Set(ids.filter(isItemId));
  return TOOLBAR_ITEM_IDS.filter((id) => set.has(id));
}

/**
 * 保存値を読む。未設定・壊れた値は既定に戻す。
 * 空配列は「全部メニューへしまう」という利用者の選択なので、既定には戻さない。
 */
export function parsePinned(raw: string | null): ToolbarItemId[] {
  if (raw === null) return [...DEFAULT_PINNED];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [...DEFAULT_PINNED];
    return normalizePinned(v);
  } catch {
    return [...DEFAULT_PINNED];
  }
}

/** ピン留めを切り替える。結果は常に決まった順 */
export function togglePinned(pinned: readonly ToolbarItemId[], id: ToolbarItemId): ToolbarItemId[] {
  return pinned.includes(id)
    ? normalizePinned(pinned.filter((x) => x !== id))
    : normalizePinned([...pinned, id]);
}

export function loadPinned(): ToolbarItemId[] {
  try {
    return parsePinned(localStorage.getItem(LS_TOOLBAR_PINNED));
  } catch {
    return [...DEFAULT_PINNED];
  }
}

export function savePinned(pinned: readonly ToolbarItemId[]): void {
  try {
    localStorage.setItem(LS_TOOLBAR_PINNED, JSON.stringify(pinned));
  } catch {
    /* 保存できなくても、この窓の中では切り替わる */
  }
}
