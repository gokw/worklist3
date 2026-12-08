// ==============================================================
// 一覧の絞り込み(Issue #155)
//   カテゴリの絞り込みかタスク名の検索を使っている間は「全期間を探す」。
//     - 期間(今日・今日以降・範囲指定)の条件を外す
//     - 完了の扱い(完了のみ)と集中表示も外す(完了したものこそ過去を探したいので)
//     - 仕事/個人 と「予定のみ」は残す
//     - 結果は新しい順。ふだんの並びをそのまま上下逆さにしたもの(#157)
//   使っていないときは、これまでどおり期間などで絞り込む。
//
//   正規表現(/パターン/)は対象が全件になると、書き方次第で固まりうる。
//   全体で時間を測り、予算を超えたらそこで打ち切って「打ち切った」と返す。
// ==============================================================
import type { DoneFilter, Task } from "../types";
import { matchesCategoryFilter } from "./logic";
import { compareTasks } from "./sort";

/** 全期間検索で最初に描く行数。「さらに表示」でこれだけ足す */
export const SEARCH_RENDER_STEP = 100;
/** タスク名の判定に使ってよい時間(ミリ秒)。超えたら打ち切る */
export const TITLE_MATCH_BUDGET_MS = 300;

export interface FilterInput {
  /** 仕事/個人 の判定 */
  matchesMode: (t: Task) => boolean;
  /** 期間の判定(全期間検索では使わない) */
  matchesPeriod: (t: Task) => boolean;
  doneFilter: DoneFilter;
  plannedOnly: boolean;
  categoryFilter: string;
  /** タスク名の判定。null は検索していない */
  titleMatcher: ((title: string) => boolean) | null;
  /** 経過時間の計測(テストで差し替える) */
  now?: () => number;
}

export interface FilterResult {
  list: Task[];
  /** 全期間を探したか(カテゴリかタスク名で絞り込み中) */
  searchAll: boolean;
  /** タスク名の判定が時間切れで途中までしか見ていない */
  truncated: boolean;
}

/** カテゴリかタスク名のどちらかで絞り込んでいるか */
export function isSearchActive(
  categoryFilter: string,
  titleMatcher: ((title: string) => boolean) | null
): boolean {
  return categoryFilter !== "" || titleMatcher !== null;
}

export function filterTasks(tasks: Task[], f: FilterInput): FilterResult {
  const searchAll = isSearchActive(f.categoryFilter, f.titleMatcher);
  let list = tasks.filter((t) => f.matchesMode(t) && (searchAll || f.matchesPeriod(t)));
  if (!searchAll && f.doneFilter === "onlyDone") list = list.filter((t) => !!t.actEnd);
  if (f.plannedOnly) list = list.filter((t) => !!t.planStart);
  if (f.categoryFilter) list = list.filter((t) => matchesCategoryFilter(t.category, f.categoryFilter));

  let truncated = false;
  if (f.titleMatcher) {
    const match = f.titleMatcher;
    const now = f.now ?? (() => performance.now());
    const start = now();
    const out: Task[] = [];
    for (let i = 0; i < list.length; i++) {
      // 毎回測ると重いので64件ごとに見る
      if ((i & 63) === 0 && i > 0 && now() - start > TITLE_MATCH_BUDGET_MS) {
        truncated = true;
        break;
      }
      if (match(list[i].title)) out.push(list[i]);
    }
    list = out;
  }
  return { list, searchAll, truncated };
}

/**
 * 全期間検索の結果の並び(#157)。ふだんの並び(compareTasks)をそのまま上下逆さにする。
 * 日付も同じ日の中の時刻も、上から下まで一方向(新しい→古い)にそろえるため。
 * (以前は日付だけ降順・同じ日の中は昇順で、1日に複数件あるとジグザグに見えた)
 * 日付なし(毎日のタスク)だけは例外で最後に置く(逆さにすると先頭に来て邪魔なため)。
 */
export function compareSearchResults(a: Task, b: Task): number {
  if (!a.date !== !b.date) return a.date ? -1 : 1;
  return -compareTasks(a, b);
}
