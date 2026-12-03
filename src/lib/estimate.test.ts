import { describe, expect, it } from "vitest";
import {
  ESTIMATE_MAX,
  clampEstimate,
  formatEstimateInput,
  parseEstimateInput,
  sanitizeEstimateInput,
} from "./estimate";

describe("sanitizeEstimateInput", () => {
  it("半角数字はそのまま", () => {
    expect(sanitizeEstimateInput("30")).toBe("30");
    expect(sanitizeEstimateInput("0")).toBe("0");
  });

  it("全角数字は半角に直る", () => {
    expect(sanitizeEstimateInput("１２０")).toBe("120");
    expect(sanitizeEstimateInput("1２0")).toBe("120");
  });

  it("英字・記号・マイナス・小数点・指数表記は落ちる", () => {
    expect(sanitizeEstimateInput("abc")).toBe("");
    expect(sanitizeEstimateInput("-5")).toBe("5");
    expect(sanitizeEstimateInput("1.5")).toBe("15");
    expect(sanitizeEstimateInput("1e3")).toBe("13");
    expect(sanitizeEstimateInput("120分")).toBe("120");
    expect(sanitizeEstimateInput(" 1,200 ")).toBe("1200");
  });

  it("数字もどき(丸数字・上付き・他の文字体系の数字)は通さない", () => {
    expect(sanitizeEstimateInput("①")).toBe("");
    expect(sanitizeEstimateInput("²")).toBe("");
    expect(sanitizeEstimateInput("٣")).toBe(""); // アラビア・インド数字
    expect(sanitizeEstimateInput("Ⅻ")).toBe("");
    expect(sanitizeEstimateInput("𝟓")).toBe(""); // 数学用太字
  });

  it("HTML・スクリプトらしき文字列は数字以外が全部落ちる", () => {
    expect(sanitizeEstimateInput("<script>alert(1)</script>")).toBe("1");
    expect(sanitizeEstimateInput('"><img src=x onerror=alert(1)>')).toBe("1");
    expect(sanitizeEstimateInput("1; DROP TABLE tasks")).toBe("1");
  });

  it("先頭の余分な0は落ちる(0だけは残る)", () => {
    expect(sanitizeEstimateInput("0030")).toBe("30");
    expect(sanitizeEstimateInput("000")).toBe("0");
  });

  it("最大4桁で切る", () => {
    expect(sanitizeEstimateInput("12345")).toBe("1234");
    expect(sanitizeEstimateInput("99999999999999999999")).toBe("9999");
    expect(sanitizeEstimateInput("00012345")).toBe("1234");
  });
});

describe("parseEstimateInput", () => {
  it("数値になる", () => {
    expect(parseEstimateInput("30")).toBe(30);
    expect(parseEstimateInput("９０")).toBe(90);
  });
  it("空欄・数字なしは0", () => {
    expect(parseEstimateInput("")).toBe(0);
    expect(parseEstimateInput("abc")).toBe(0);
  });
  it("上限を超えない", () => {
    expect(parseEstimateInput("123456")).toBe(1234);
    expect(parseEstimateInput("9999")).toBe(ESTIMATE_MAX);
  });
});

describe("formatEstimateInput", () => {
  it("0は空欄、それ以外は数字", () => {
    expect(formatEstimateInput(0)).toBe("");
    expect(formatEstimateInput(45)).toBe("45");
  });
});

describe("clampEstimate", () => {
  it("0以上の整数・上限内に揃える", () => {
    expect(clampEstimate(30)).toBe(30);
    expect(clampEstimate(-10)).toBe(0);
    expect(clampEstimate(12.7)).toBe(12);
    expect(clampEstimate(1e9)).toBe(ESTIMATE_MAX);
  });
  it("数値でないものは0", () => {
    expect(clampEstimate("30")).toBe(0);
    expect(clampEstimate(NaN)).toBe(0);
    expect(clampEstimate(Infinity)).toBe(0);
    expect(clampEstimate(undefined)).toBe(0);
    expect(clampEstimate(null)).toBe(0);
  });
});
