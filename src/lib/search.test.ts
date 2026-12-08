import { describe, expect, it } from "vitest";
import type { Task } from "../types";
import { createTask } from "./logic";
import { sortTasks } from "./sort";
import { NO_CATEGORY } from "./logic";
import {
  TITLE_MATCH_BUDGET_MS,
  compareSearchResults,
  filterTasks,
  isSearchActive,
  type FilterInput,
} from "./search";

const TODAY = "2026-12-08";
const mk = (p: Partial<Task>): Task => createTask({ date: TODAY, ...p });

const tasks = [
  mk({ title: "今日の報告", category: "報告", date: TODAY }),
  mk({ title: "先月の報告", category: "報告", date: "2026-11-02", actEnd: "10:00" }),
  mk({ title: "去年の報告", category: "報告", date: "2025-12-01", actEnd: "09:00" }),
  mk({ title: "去年の会議", category: "会議", date: "2025-12-02" }),
  mk({ title: "個人の報告", category: "報告", date: "2025-06-01", scope: "personal" }),
  mk({ title: "分類なし", category: "", date: "2025-01-01" }),
];

const base: FilterInput = {
  matchesMode: (t) => t.scope === "work",
  matchesPeriod: (t) => t.date === TODAY, // 「今日」表示
  doneFilter: "all",
  plannedOnly: false,
  categoryFilter: "",
  titleMatcher: null,
};
const titles = (r: { list: Task[] }) => r.list.map((t) => t.title);
const includes = (q: string) => (s: string) => s.includes(q);

describe("isSearchActive", () => {
  it("カテゴリかタスク名のどちらかで絞り込んでいれば true", () => {
    expect(isSearchActive("", null)).toBe(false);
    expect(isSearchActive("報告", null)).toBe(true);
    expect(isSearchActive(NO_CATEGORY, null)).toBe(true);
    expect(isSearchActive("", includes("x"))).toBe(true);
  });
});

describe("filterTasks", () => {
  it("絞り込みなしは期間どおり(今日だけ)", () => {
    const r = filterTasks(tasks, base);
    expect(r.searchAll).toBe(false);
    expect(titles(r)).toEqual(["今日の報告"]);
  });

  it("カテゴリで絞り込むと、今日表示のままでも過去のそのカテゴリが出る", () => {
    const r = filterTasks(tasks, { ...base, categoryFilter: "報告" });
    expect(r.searchAll).toBe(true);
    expect(titles(r).sort()).toEqual(["今日の報告", "先月の報告", "去年の報告"].sort());
  });

  it("カテゴリ「未設定」でも全期間", () => {
    const r = filterTasks(tasks, { ...base, categoryFilter: NO_CATEGORY });
    expect(titles(r)).toEqual(["分類なし"]);
  });

  it("タスク名で検索すると、今日表示のままでも過去のタスクが出る", () => {
    const r = filterTasks(tasks, { ...base, titleMatcher: includes("去年") });
    expect(titles(r).sort()).toEqual(["去年の会議", "去年の報告"].sort());
  });

  it("両方使えば両方に合うものを全期間から", () => {
    const r = filterTasks(tasks, { ...base, categoryFilter: "報告", titleMatcher: includes("去年") });
    expect(titles(r)).toEqual(["去年の報告"]);
  });

  it("仕事/個人 は全期間検索でも残る", () => {
    const r = filterTasks(tasks, { ...base, categoryFilter: "報告" });
    expect(titles(r)).not.toContain("個人の報告");
  });

  it("「完了のみ」は全期間検索では外れる(通常時は効く)", () => {
    expect(titles(filterTasks(tasks, { ...base, doneFilter: "onlyDone" }))).toEqual([]);
    const r = filterTasks(tasks, { ...base, doneFilter: "onlyDone", categoryFilter: "報告" });
    expect(r.list.length).toBe(3);
  });

  it("「予定のみ」は全期間検索でも残る", () => {
    const withPlan = [...tasks, mk({ title: "去年の報告(予定)", category: "報告", date: "2025-11-11", planStart: "09:00" })];
    const r = filterTasks(withPlan, { ...base, plannedOnly: true, categoryFilter: "報告" });
    expect(titles(r)).toEqual(["去年の報告(予定)"]);
  });

  it("タスク名の判定が時間切れなら打ち切って知らせる", () => {
    const many = Array.from({ length: 1000 }, (_, i) => mk({ title: `t${i}` }));
    let clock = 0;
    const r = filterTasks(many, {
      ...base,
      titleMatcher: () => true,
      now: () => (clock += TITLE_MATCH_BUDGET_MS / 4), // 測るたびに時間が進む
    });
    expect(r.truncated).toBe(true);
    expect(r.list.length).toBeLessThan(1000);
  });

  it("時間内なら打ち切らない", () => {
    const r = filterTasks(tasks, { ...base, titleMatcher: includes("報告"), now: () => 0 });
    expect(r.truncated).toBe(false);
  });
});

describe("compareSearchResults", () => {
  it("日付の新しい順、日付なしは最後", () => {
    const list = [
      mk({ title: "古", date: "2025-01-01" }),
      mk({ title: "毎日", date: undefined }),
      mk({ title: "新", date: "2026-12-01" }),
      mk({ title: "中", date: "2026-06-01" }),
    ];
    expect([...list].sort(compareSearchResults).map((t) => t.title)).toEqual(["新", "中", "古", "毎日"]);
  });
  it("同じ日の中も新しい順(夜→朝)。日付と向きがそろう(#157)", () => {
    const list = [
      mk({ title: "午前", date: TODAY, planStart: "09:00" }),
      mk({ title: "午後", date: TODAY, planStart: "13:00" }),
    ];
    expect([...list].sort(compareSearchResults).map((t) => t.title)).toEqual(["午後", "午前"]);
  });

  it("1日に複数件あってもジグザグにならない(ふだんの並びの上下逆さ。#157)", () => {
    const days = ["2026-12-06", "2026-12-07", "2026-12-08"];
    const times = ["08:30", "13:30", "17:45"];
    const list = days.flatMap((d) =>
      times.map((tm) => mk({ title: `${d} ${tm}`, date: d, actStart: tm, actEnd: tm }))
    );
    const daily = mk({ title: "毎日", date: undefined });
    const sorted = [...list, daily].sort(compareSearchResults).map((t) => t.title);
    // 日付なし以外は、ふだんの並び(sortTasks)のちょうど逆
    expect(sorted.slice(0, -1)).toEqual(sortTasks(list).map((t) => t.title).reverse());
    // 上から下まで「日付＋時刻」が一方向に減っていく
    const keys = sorted.slice(0, -1);
    expect(keys).toEqual([...keys].sort().reverse());
    expect(sorted.at(-1)).toBe("毎日");
  });

  it("待ち・時刻なしも、ふだんの並びを逆さにした位置に来る", () => {
    const list = [
      mk({ title: "朝", date: TODAY, planStart: "09:00" }),
      mk({ title: "時刻なし", date: TODAY }),
      mk({ title: "待ち", date: TODAY, waiting: true }),
      mk({ title: "前日", date: "2026-12-07", planStart: "18:00" }),
    ];
    expect([...list].sort(compareSearchResults).map((t) => t.title)).toEqual([
      "待ち",
      "時刻なし",
      "朝",
      "前日",
    ]);
  });
});
