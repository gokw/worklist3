// ==============================================================
// カテゴリの候補とおすすめ(Issue #155)
//   表示中の範囲ではなく、保存している過去のタスクすべてを材料にする。
//
//   重くしないために:
//   - 材料の集計(索引)はタスクが変わったときだけ作る(呼び出し側で useMemo)。
//     打鍵のたびに行うのは索引を引くことだけ。
//   - 同じ「タイトル＋カテゴリ」はまとめて1件にする(繰り返しタスクで何百件も
//     同じ行があっても、索引はその分だけ小さく済む)。
//   - タイトルは2文字ずつの片(bigram)に分け、片 → 行 の対応表を引く。
//     形態素解析の辞書は持ち込まない。
// ==============================================================
import type { Task } from "../types";

/** 新しいものほど重い。この日数で重みが半分になる */
export const HALF_LIFE_DAYS = 90;
/** おすすめの最大件数 */
export const SUGGEST_LIMIT = 3;
/** これ未満の似かたは「似ていない」とみなす(Dice 係数) */
export const MIN_SIMILARITY = 0.3;

const DAY_MS = 86_400_000;

/** タスクが「いつのものか」。日付があれば日付、無ければ最終更新日 */
function taskDay(t: Task): string {
  return t.date ?? (t.updatedAt ?? "").slice(0, 10);
}

/** 今日からの経過日数に応じた重み(今日=1、HALF_LIFE_DAYS 前=0.5) */
export function recencyWeight(day: string, today: string): number {
  const d = Date.parse(day);
  const n = Date.parse(today);
  if (!Number.isFinite(d) || !Number.isFinite(n)) return 0.5 ** 4; // 日付不明はかなり軽く
  const age = Math.max(0, (n - d) / DAY_MS);
  return 0.5 ** (age / HALF_LIFE_DAYS);
}

/**
 * カテゴリを「よく使う・最近使った」順に並べる。
 * 点数 = そのカテゴリのタスクの重み(recencyWeight)の合計。同点は文字順。
 */
export function rankCategories(tasks: Task[], today: string): string[] {
  const score = new Map<string, number>();
  for (const t of tasks) {
    if (!t.category) continue;
    score.set(t.category, (score.get(t.category) ?? 0) + recencyWeight(taskDay(t), today));
  }
  return [...score.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ja"))
    .map(([c]) => c);
}

/** 比較用にタイトルを整える(英字の大小・空白を無視) */
function normalizeTitle(s: string): string {
  return s.toLowerCase().replace(/\s+/g, "");
}

/** 2文字ずつの片(重複なし)。1文字のときはその1文字 */
export function bigrams(s: string): string[] {
  const n = normalizeTitle(s);
  if (n.length === 0) return [];
  if (n.length === 1) return [n];
  const set = new Set<string>();
  for (let i = 0; i < n.length - 1; i++) set.add(n.slice(i, i + 2));
  return [...set];
}

interface Entry {
  category: string;
  gramCount: number;
  /** 同じタイトル＋カテゴリの全タスクの重みの合計 */
  weight: number;
}

export interface CategorySuggester {
  /** タイトルに似た過去タスクのカテゴリを、点数の高い順に最大 SUGGEST_LIMIT 件 */
  suggest: (title: string) => string[];
}

/** 索引を作る。タスクが変わったときだけ呼ぶこと */
export function buildCategorySuggester(tasks: Task[], today: string): CategorySuggester {
  // 1. 同じ「タイトル＋カテゴリ」をまとめる
  const byKey = new Map<string, { title: string; category: string; weight: number }>();
  for (const t of tasks) {
    if (!t.category || !t.title) continue;
    const title = normalizeTitle(t.title);
    if (!title) continue;
    const key = `${title}\u0000${t.category}`;
    const w = recencyWeight(taskDay(t), today);
    const e = byKey.get(key);
    if (e) e.weight += w;
    else byKey.set(key, { title, category: t.category, weight: w });
  }

  // 2. 片 → 行番号 の対応表
  const entries: Entry[] = [];
  const postings = new Map<string, number[]>();
  for (const { title, category, weight } of byKey.values()) {
    const grams = bigrams(title);
    const idx = entries.length;
    entries.push({ category, gramCount: grams.length, weight });
    for (const g of grams) {
      const list = postings.get(g);
      if (list) list.push(idx);
      else postings.set(g, [idx]);
    }
  }

  const suggest = (title: string): string[] => {
    if (title.trim().length < 2) return []; // 短すぎる入力では推測しない(従来どおり)
    const q = bigrams(title);
    if (q.length === 0) return [];
    // 行ごとに重なった片の数を数える
    const overlap = new Map<number, number>();
    for (const g of q) {
      const list = postings.get(g);
      if (!list) continue;
      for (const i of list) overlap.set(i, (overlap.get(i) ?? 0) + 1);
    }
    // 似かた(Dice 係数) × 新しさ をカテゴリごとに足す
    const score = new Map<string, number>();
    for (const [i, n] of overlap) {
      const e = entries[i];
      const dice = (2 * n) / (q.length + e.gramCount);
      if (dice < MIN_SIMILARITY) continue;
      score.set(e.category, (score.get(e.category) ?? 0) + dice * dice * e.weight);
    }
    return [...score.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ja"))
      .slice(0, SUGGEST_LIMIT)
      .map(([c]) => c);
  };

  return { suggest };
}
