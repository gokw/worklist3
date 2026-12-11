import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  MAX_MS,
  MEDITATION_CATEGORY,
  MEDITATION_TITLE,
  OVERDUE_TITLE,
  TAP_GUARD_MS,
  applyTitleSuffix,
  baseTitleOf,
  buildMeditationTask,
  canEndByTap,
  clampTarget,
  durationMemo,
  effectiveEndAt,
  elapsedMs,
  formatClock,
  formatDurationJa,
  isOverdue,
  parsePending,
  parseSession,
  parseSettings,
  suffixOf,
  targetReached,
  withPoint,
  type MeditationSession,
} from "./meditation";

const START = new Date(2026, 11, 11, 7, 2, 0).getTime(); // 2026-12-11 07:02:00(端末の時刻)
const MIN = 60_000;
const sess = (p: Partial<MeditationSession> = {}): MeditationSession => ({
  startedAt: START,
  targetMin: 0,
  sound: false,
  ...p,
});

describe("時間の判定", () => {
  it("経過は開始時刻との差。開始より前は0", () => {
    expect(elapsedMs(sess(), START + 5 * MIN)).toBe(5 * MIN);
    expect(elapsedMs(sess(), START - 1000)).toBe(0);
  });

  it("目標に達したか。目標なしは常に false", () => {
    expect(targetReached(sess({ targetMin: 10 }), START + 10 * MIN - 1)).toBe(false);
    expect(targetReached(sess({ targetMin: 10 }), START + 10 * MIN)).toBe(true);
    expect(targetReached(sess({ targetMin: 0 }), START + 60 * MIN)).toBe(false);
  });

  it("開始直後3秒はタップで終えられない", () => {
    expect(canEndByTap(sess(), START + TAP_GUARD_MS - 1)).toBe(false);
    expect(canEndByTap(sess(), START + TAP_GUARD_MS)).toBe(true);
  });

  it("30分ちょうどは終わらせ忘れではない。超えたら終わらせ忘れ", () => {
    expect(isOverdue(sess(), START + MAX_MS)).toBe(false);
    expect(isOverdue(sess(), START + MAX_MS + 1)).toBe(true);
  });

  it("目標時間は0〜30の整数にそろう", () => {
    expect(clampTarget(15)).toBe(15);
    expect(clampTarget(45)).toBe(30);
    expect(clampTarget(-3)).toBe(0);
    expect(clampTarget(7.9)).toBe(7);
    expect(clampTarget("10")).toBe(0);
  });
});

describe("表示", () => {
  it("瞑想中の時計", () => {
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(754_000)).toBe("12:34");
    expect(formatClock(3_723_000)).toBe("1:02:03");
  });
  it("日本語の長さ", () => {
    expect(formatDurationJa(34_000)).toBe("34秒");
    expect(formatDurationJa(754_000)).toBe("12分34秒");
    expect(formatDurationJa(10 * MIN)).toBe("10分");
    expect(formatDurationJa(134 * MIN)).toBe("2時間14分");
    expect(formatDurationJa(120 * MIN)).toBe("2時間");
  });
});

describe("記録の組み立て", () => {
  it("個人・カテゴリ「瞑想」・開始日・開始/終了実績・メモ", () => {
    const t = buildMeditationTask({ session: sess({ targetMin: 10 }), endAt: START + 12 * MIN + 34_000, point: null });
    expect(t.title).toBe(MEDITATION_TITLE);
    expect(t.scope).toBe("personal");
    expect(t.category).toBe(MEDITATION_CATEGORY);
    expect(t.date).toBe("2026-12-11");
    expect(t.actStart).toBe("07:02");
    expect(t.actEnd).toBe("07:14");
    expect(t.memos[0]).toBe("瞑想 12分34秒(目標 10分・達成)");
  });

  it("目標前に終えたら「達成」は付かない。目標なしは長さだけ", () => {
    expect(durationMemo(sess({ targetMin: 10 }), START + 8 * MIN)).toBe("瞑想 8分(目標 10分)");
    expect(durationMemo(sess(), START + 8 * MIN)).toBe("瞑想 8分");
  });

  it("1分未満でも記録する(開始と終了が同じ分)", () => {
    const t = buildMeditationTask({ session: sess(), endAt: START + 40_000, point: null });
    expect(t.actStart).toBe("07:02");
    expect(t.actEnd).toBe("07:02");
    expect(t.memos[0]).toBe("瞑想 40秒");
  });

  it("30分を超えて終えたら、終了は開始+30分・タスク名に印・実際の経過はメモ", () => {
    const endAt = START + 134 * MIN;
    const t = buildMeditationTask({ session: sess({ targetMin: 20 }), endAt, point: null });
    expect(t.title).toBe(OVERDUE_TITLE);
    expect(t.actEnd).toBe("07:32");
    expect(t.memos[0]).toBe("瞑想 30分(終了忘れ。実際の経過 2時間14分)");
    expect(effectiveEndAt(sess(), endAt)).toBe(START + MAX_MS);
  });

  it("日をまたいでも日付は開始した日", () => {
    const late = new Date(2026, 11, 11, 23, 50, 0).getTime();
    const t = buildMeditationTask({ session: sess({ startedAt: late }), endAt: late + 15 * MIN, point: null });
    expect(t.date).toBe("2026-12-11");
    expect(t.actStart).toBe("23:50");
    expect(t.actEnd).toBe("00:05");
  });

  it("位置があれば座標をメモ2行目、マップをリンクに。無ければ理由", () => {
    const withPos = buildMeditationTask({ session: sess(), endAt: START + 5 * MIN, point: { lat: 35.1, lng: 139.2 } });
    expect(withPos.memos[1]).toBe("35.100000, 139.200000");
    expect(withPos.links).toEqual(["https://www.google.com/maps/search/?api=1&query=35.1,139.2"]);
    const noPos = buildMeditationTask({ session: sess(), endAt: START + 5 * MIN, point: null, geoReason: "取得できず" });
    expect(noPos.memos[1]).toBe("位置情報なし(取得できず)");
    expect(noPos.links).toEqual([]);
  });

  it("後から位置を付けられる(長さのメモは残る)", () => {
    const t = buildMeditationTask({ session: sess(), endAt: START + 5 * MIN, point: null, geoReason: "取得中" });
    const u = withPoint(t, { lat: 1, lng: 2, accuracy: 12 });
    expect(u.memos[0]).toBe(t.memos[0]);
    expect(u.memos[1]).toBe("1.000000, 2.000000 (±12m)");
    expect(u.links.length).toBe(1);
  });
});

describe("タイトルの追記", () => {
  it("「瞑想：追記」。空なら土台のまま", () => {
    expect(applyTitleSuffix(MEDITATION_TITLE, "雑念多め")).toBe("瞑想：雑念多め");
    expect(applyTitleSuffix(MEDITATION_TITLE, "  ")).toBe("瞑想");
    expect(applyTitleSuffix(MEDITATION_TITLE, "  呼吸に集中 ")).toBe("瞑想：呼吸に集中");
  });

  it("「瞑想：」まで打っても二重にしない", () => {
    expect(applyTitleSuffix(MEDITATION_TITLE, "瞑想：雑念多め")).toBe("瞑想：雑念多め");
    expect(applyTitleSuffix(MEDITATION_TITLE, "瞑想:瞑想：雑念")).toBe("瞑想：雑念");
    expect(applyTitleSuffix(MEDITATION_TITLE, "瞑想：")).toBe("瞑想");
  });

  it("終わらせ忘れの記録は印を残したまま追記", () => {
    expect(applyTitleSuffix(OVERDUE_TITLE, "寝落ち")).toBe(`${OVERDUE_TITLE}：寝落ち`);
    expect(applyTitleSuffix(OVERDUE_TITLE, `${OVERDUE_TITLE}：寝落ち`)).toBe(`${OVERDUE_TITLE}：寝落ち`);
  });

  it("土台と追記部分の取り出し", () => {
    expect(baseTitleOf("瞑想：雑念")).toBe(MEDITATION_TITLE);
    expect(baseTitleOf(`${OVERDUE_TITLE}：寝落ち`)).toBe(OVERDUE_TITLE);
    expect(suffixOf("瞑想：雑念")).toBe("雑念");
    expect(suffixOf("瞑想")).toBe("");
    expect(suffixOf(`${OVERDUE_TITLE}：寝落ち`)).toBe("寝落ち");
  });
});

describe("保存の読み込み(壊れた値は捨てる)", () => {
  it("設定。無い・壊れていれば既定", () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("{oops")).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('{"targetMin":15,"sound":true}')).toEqual({ targetMin: 15, sound: true });
    expect(parseSettings('{"targetMin":99,"sound":"yes"}')).toEqual({ targetMin: 30, sound: false });
  });

  it("瞑想中の状態。開始時刻が無い・おかしいものは捨てる", () => {
    expect(parseSession(null)).toBeNull();
    expect(parseSession("[]")).toBeNull();
    expect(parseSession('{"targetMin":10}')).toBeNull();
    expect(parseSession('{"startedAt":-5}')).toBeNull();
    expect(parseSession(JSON.stringify({ startedAt: START, targetMin: 10, sound: true }))).toEqual({
      startedAt: START,
      targetMin: 10,
      sound: true,
    });
  });

  it("未保存の記録。タスクらしいものだけ残す", () => {
    expect(parsePending(null)).toEqual([]);
    expect(parsePending("{}")).toEqual([]);
    const t = buildMeditationTask({ session: sess(), endAt: START + MIN, point: null });
    expect(parsePending(JSON.stringify([t, { foo: 1 }, null]))).toEqual([t]);
  });
});
