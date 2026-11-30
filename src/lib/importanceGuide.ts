// ==============================================================
// 重要度(S〜E)の運用ガイドの文言(Issue #144)
//   表の「重要度」見出しにマウスを乗せたときの吹き出しに出す。
//   運用ルールは見直す前提なので、文言はすべてここに集める。
//   画面側(ImportanceGuidePopover)は並べて出すだけで、意味を足さない。
//   ※表示専用。重要度の値・並び順・保存形式には一切関わらない。
// ==============================================================
import type { Importance } from "../types";

export interface ImportanceGuideRow {
  /** 名称 */
  name: string;
  /** 定義 */
  definition: string;
  /** 実行時間の扱い */
  time: string;
}

/** ① ランク一覧。Record にしているので、6ランクの書き漏れは型検査で落ちる */
export const IMPORTANCE_GUIDE: Record<Importance, ImportanceGuideRow> = {
  S: { name: "最優先", definition: "重要かつ緊急。ほかの作業より先に対応する", time: "直ちに着手時間を確保する" },
  A: { name: "重要", definition: "緊急でなくても、計画的に進める価値が高い作業", time: "集中して取り組む時間を予約する" },
  B: { name: "通常", definition: "実行する必要がある通常作業", time: "個別またはまとめ処理の時間枠を決める" },
  C: { name: "未整理・受付", definition: "とりあえず登録した作業。優先順位や実行時期は未決定", time: "時間の確保は不要" },
  D: { name: "保留・いつかやる", definition: "当面着手しない作業", time: "実行時間は確保しない" },
  E: { name: "ルーチン", definition: "日次・週次などの繰り返し業務", time: "定期的な処理時間を確保する" },
};

/** ② 基本原則 */
export const GUIDE_PRINCIPLE = "S/A/B は実行時間を確保する";
export const GUIDE_PRINCIPLE_NOTE =
  "優先順位を付けても、実行する時間を取らなければタスクは積み残される。特に A(重要だが緊急ではない)が日常業務に埋もれないよう、意識して時間を取る。";

/** ③ アイゼンハワー・マトリクス。[上段左, 上段右, 下段左, 下段右] の順 */
export interface Quadrant {
  label: string;
  /** 主に対応するランク(1対1ではないので「主に」として小さく添える) */
  hint: string;
  /** 強調する象限(第2象限=A) */
  emphasis?: boolean;
}
export const QUADRANTS: [Quadrant, Quadrant, Quadrant, Quadrant] = [
  { label: "第1象限 重要・緊急", hint: "主に S" },
  { label: "第2象限 重要・緊急でない", hint: "主に A", emphasis: true },
  { label: "第3象限 重要でない・緊急", hint: "B の一部" },
  { label: "第4象限 重要でない・緊急でない", hint: "D の一部" },
];

/** ④ C/D/E の位置付けと注意事項 */
export const GUIDE_NOTES: string[] = [
  "4象限と SABCDE は1対1の対応ではない。4象限は重要度と緊急度を判断する考え方、SABCDE は worklist3 上での扱い(実行・受付・保留・ルーチン)を示す分類。",
  "C は未整理・受付なので、4象限の外側にある。",
  "E はルーチン専用で、4象限とは独立した区分。最低優先度という意味ではない。",
  "B は第3象限だけを意味しない。必要な通常作業を扱う。",
  "D には、重要でも意図的に後回しにした作業が含まれることがある。",
];

/** ⑤ PJ管理との役割分担 */
export const GUIDE_ROLES: [string, string][] = [
  ["Microsoft Loop", "PJ の目的・進捗・マイルストーン・課題・関係者・次の一手を管理する"],
  ["worklist3", "PJ から発生した具体的な作業、通常業務、ルーチンを管理する(PJ そのものは管理しない)"],
];
export const GUIDE_ROLES_NOTE =
  "PJ に関連する作業も S/A/B/C/D で分類する。週次の PJ レビューなど、定期的な管理作業は E として登録できる。";
export const GUIDE_ROLE_EXAMPLES: [Importance, string][] = [
  ["E", "週次PJレビュー(毎週月曜・20分)"],
  ["A", "脆弱性管理改善の責任分担案を作成(60分)"],
  ["B", "関係部署に回答状況を確認(15分)"],
  ["S", "重大なセキュリティ案件の初動対応"],
];
