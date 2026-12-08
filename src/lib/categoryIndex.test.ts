import { describe, expect, it } from "vitest";
import type { Task } from "../types";
import { createTask } from "./logic";
import {
  HALF_LIFE_DAYS,
  bigrams,
  buildCategorySuggester,
  rankCategories,
  recencyWeight,
} from "./categoryIndex";

const TODAY = "2026-12-08";
const t = (title: string, category: string, date: string): Task =>
  createTask({ title, category, date });

describe("recencyWeight", () => {
  it("今日は1、半減期で0.5", () => {
    expect(recencyWeight(TODAY, TODAY)).toBe(1);
    const d = new Date(Date.parse(TODAY) - HALF_LIFE_DAYS * 86_400_000).toISOString().slice(0, 10);
    expect(recencyWeight(d, TODAY)).toBeCloseTo(0.5, 5);
  });
  it("未来の日付は1を超えない", () => {
    expect(recencyWeight("2027-01-01", TODAY)).toBe(1);
  });
  it("日付が読めないときは小さい重み", () => {
    expect(recencyWeight("", TODAY)).toBeLessThan(0.1);
  });
});

describe("rankCategories", () => {
  it("よく使うもの・最近使ったものが上", () => {
    const tasks = [
      t("a", "めったに", "2024-01-01"),
      t("b", "よく使う", "2026-12-01"),
      t("c", "よく使う", "2026-12-02"),
      t("d", "最近1回", "2026-12-07"),
    ];
    expect(rankCategories(tasks, TODAY)).toEqual(["よく使う", "最近1回", "めったに"]);
  });
  it("昔たくさん使ったものより、最近少し使ったものが上に来うる", () => {
    const old = Array.from({ length: 3 }, (_, i) => t(`x${i}`, "昔", "2024-12-01"));
    const recent = [t("y", "最近", "2026-12-08")];
    expect(rankCategories([...old, ...recent], TODAY)[0]).toBe("最近");
  });
  it("空のカテゴリは出さない", () => {
    expect(rankCategories([t("a", "", TODAY)], TODAY)).toEqual([]);
  });
  it("表示中かどうかに関係なく全タスクから出す(渡したもの全部を使う)", () => {
    const tasks = [t("a", "今日", TODAY), t("b", "去年", "2025-12-08")];
    expect(rankCategories(tasks, TODAY)).toEqual(["今日", "去年"]);
  });
});

describe("bigrams", () => {
  it("2文字ずつ・重複なし・大小と空白は無視", () => {
    expect(bigrams("週次報告")).toEqual(["週次", "次報", "報告"]);
    expect(bigrams("A B")).toEqual(["ab"]);
    expect(bigrams("ああああ")).toEqual(["ああ"]);
    expect(bigrams("")).toEqual([]);
  });
});

describe("buildCategorySuggester", () => {
  it("言い回しや語順が少し違っても当たる(まるごと含み合わなくてよい)", () => {
    const s = buildCategorySuggester([t("週次報告の作成", "報告", "2026-11-01")], TODAY);
    expect(s.suggest("週次報告を作る")).toEqual(["報告"]);
    expect(s.suggest("報告作成 週次")).toEqual(["報告"]);
  });

  it("候補は最大3件、似ているほど・新しいほど上", () => {
    const s = buildCategorySuggester(
      [
        t("サーバ定期点検", "運用", "2026-12-01"),
        t("サーバ定期点検", "運用", "2026-11-24"),
        t("サーバ点検の報告", "報告", "2026-12-01"),
        t("サーバ更改の稟議", "稟議", "2026-10-01"),
        t("サーバ移設", "移設", "2026-06-01"),
      ],
      TODAY
    );
    const r = s.suggest("サーバ定期点検");
    expect(r[0]).toBe("運用");
    expect(r.length).toBeLessThanOrEqual(3);
  });

  it("同じ似かたなら新しいほうのカテゴリが1位", () => {
    const s = buildCategorySuggester(
      [t("請求書の確認", "経理(旧)", "2025-01-10"), t("請求書の確認", "経理", "2026-12-01")],
      TODAY
    );
    expect(s.suggest("請求書の確認")).toEqual(["経理", "経理(旧)"]);
  });

  it("似ていないものは出さない", () => {
    const s = buildCategorySuggester([t("歯医者の予約", "私用", TODAY)], TODAY);
    expect(s.suggest("週次報告")).toEqual([]);
  });

  it("2文字未満の入力では推測しない", () => {
    const s = buildCategorySuggester([t("会議", "会議", TODAY)], TODAY);
    expect(s.suggest("会")).toEqual([]);
    expect(s.suggest(" ")).toEqual([]);
  });

  it("カテゴリ・タイトルが空のタスクは材料にしない", () => {
    const s = buildCategorySuggester([t("会議準備", "", TODAY), t("", "会議", TODAY)], TODAY);
    expect(s.suggest("会議準備")).toEqual([]);
  });
});

describe("1万件での速さ(Issue #155 の目安: 索引 20ms / 1打鍵 5ms)", () => {
  // 実データに近い形: 繰り返しタスク(同じタイトル)が多く、カテゴリは数十種類
  const words = ["週次", "報告", "会議", "準備", "確認", "稟議", "点検", "資料", "作成", "連絡", "対応", "調整", "見直し", "申請", "整理"];
  const cats = Array.from({ length: 40 }, (_, i) => `分類${i}`);
  const tasks: Task[] = [];
  for (let i = 0; i < 10_000; i++) {
    const title = `${words[i % 15]}${words[(i * 7) % 15]}${words[(i * 11) % 15]}${i % 3 === 0 ? `-${i % 500}` : ""}`;
    const day = new Date(Date.parse(TODAY) - (i % 1000) * 86_400_000).toISOString().slice(0, 10);
    tasks.push(t(title, cats[i % 40], day));
  }

  it("索引作成・候補の並べ替え・1打鍵分のおすすめ", () => {
    const t0 = performance.now();
    const s = buildCategorySuggester(tasks, TODAY);
    const t1 = performance.now();
    rankCategories(tasks, TODAY);
    const t2 = performance.now();
    const queries = ["週次報告", "会議準備の確認", "稟議申請", "資料作成と連絡", "点検"];
    for (const q of queries) s.suggest(q);
    const t3 = performance.now();
    const perQuery = (t3 - t2) / queries.length;
    console.log(
      `[#155 計測] 索引 ${(t1 - t0).toFixed(1)}ms / 並べ替え ${(t2 - t1).toFixed(1)}ms / おすすめ1回 ${perQuery.toFixed(2)}ms`
    );
    // CI の揺れを見込んで、目安の数倍で落とす(目安そのものはログで見る)
    expect(t1 - t0).toBeLessThan(200);
    expect(perQuery).toBeLessThan(50);
  });
});
