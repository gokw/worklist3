import { describe, it, expect } from "vitest";
import { createTask } from "./logic";
import {
  expectedEndLabel,
  minutesOfDay,
  remainMinAt,
  showsExpectedEnd,
  totalRemainAt,
} from "./expectedEnd";

const at = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

describe("remainMinAt", () => {
  it("未着手は見積まるごと", () => {
    expect(remainMinAt(createTask({ estimateMin: 30 }), at("10:00"))).toBe(30);
  });
  it("完了は0", () => {
    const t = createTask({ estimateMin: 30, actStart: "09:00", actEnd: "09:20" });
    expect(remainMinAt(t, at("10:00"))).toBe(0);
  });
  it("実行中は見積−経過", () => {
    const t = createTask({ estimateMin: 60, actStart: "09:40" });
    expect(remainMinAt(t, at("10:00"))).toBe(40);
  });
  it("実行中で見積を超えていたら0", () => {
    const t = createTask({ estimateMin: 15, actStart: "09:00" });
    expect(remainMinAt(t, at("10:00"))).toBe(0);
  });
  it("実行中で日をまたいでいても経過を24h折り返しで数える", () => {
    const t = createTask({ estimateMin: 60, actStart: "23:50" });
    expect(remainMinAt(t, at("00:10"))).toBe(40);
  });
  it("待ちのタスクも見積を数える", () => {
    const t = createTask({ estimateMin: 20, waiting: true });
    expect(remainMinAt(t, at("10:00"))).toBe(20);
  });
});

describe("totalRemainAt", () => {
  it("未着手・実行中・完了をまとめて足す", () => {
    const tasks = [
      createTask({ estimateMin: 30 }),
      createTask({ estimateMin: 60, actStart: "09:30" }),
      createTask({ estimateMin: 45, actStart: "08:00", actEnd: "08:40" }),
    ];
    expect(totalRemainAt(tasks, at("10:00"))).toBe(30 + 30);
  });
  it("空なら0", () => {
    expect(totalRemainAt([], at("10:00"))).toBe(0);
  });
});

describe("expectedEndLabel", () => {
  it("当日中は HH:MM", () => {
    expect(expectedEndLabel(200, at("15:20"))).toBe("18:40");
  });
  it("ちょうど24:00は翌 00:00", () => {
    expect(expectedEndLabel(60, at("23:00"))).toBe("翌 00:00");
  });
  it("日をまたぐと翌が付く", () => {
    expect(expectedEndLabel(130, at("23:00"))).toBe("翌 01:10");
  });
  it("2日以上先は N日後", () => {
    expect(expectedEndLabel(1440 + 60, at("23:00"))).toBe("2日後 00:00");
  });
  it("残り0なら undefined", () => {
    expect(expectedEndLabel(0, at("10:00"))).toBeUndefined();
  });
});

describe("showsExpectedEnd", () => {
  const base = { viewMode: "today", selectedDate: "2026-12-16", today: "2026-12-16", searchAll: false };
  it("今日ビューで今日を表示中なら出す", () => {
    expect(showsExpectedEnd(base)).toBe(true);
  });
  it("別の日を見ているときは出さない", () => {
    expect(showsExpectedEnd({ ...base, selectedDate: "2026-12-17" })).toBe(false);
  });
  it("今日ビュー以外は出さない", () => {
    for (const v of ["todayOnward", "everything", "custom"]) {
      expect(showsExpectedEnd({ ...base, viewMode: v })).toBe(false);
    }
  });
  it("全期間検索の間は出さない", () => {
    expect(showsExpectedEnd({ ...base, searchAll: true })).toBe(false);
  });
});

describe("minutesOfDay", () => {
  it("時と分から分を出す", () => {
    expect(minutesOfDay(new Date(2026, 11, 16, 9, 5))).toBe(545);
  });
});
