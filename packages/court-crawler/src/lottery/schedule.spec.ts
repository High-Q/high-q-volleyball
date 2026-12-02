import { describe, it, expect } from "vitest";
import { isLastDayOfMonthJst, lotteryTargetMonth, toJstYmd } from "./schedule.js";

describe("toJstYmd", () => {
  it("UTC では前日でも JST の暦日を返す", () => {
    // 2026-12-31 20:05 JST = 2026-12-31 11:05 UTC
    expect(toJstYmd(new Date("2026-12-31T11:05:00Z"))).toEqual({
      year: 2026,
      month: 12,
      day: 31,
    });
    // 2027-01-01 08:00 JST = 2026-12-31 23:00 UTC
    expect(toJstYmd(new Date("2026-12-31T23:00:00Z"))).toEqual({
      year: 2027,
      month: 1,
      day: 1,
    });
  });
});

describe("isLastDayOfMonthJst", () => {
  it("JST の末日 20:05（UTC 11:05）は末日", () => {
    expect(isLastDayOfMonthJst(new Date("2026-12-31T11:05:00Z"))).toBe(true);
    expect(isLastDayOfMonthJst(new Date("2026-11-30T11:05:00Z"))).toBe(true);
  });

  it("末日でない 28〜30 日は false", () => {
    expect(isLastDayOfMonthJst(new Date("2026-12-28T11:05:00Z"))).toBe(false);
    expect(isLastDayOfMonthJst(new Date("2026-12-30T11:05:00Z"))).toBe(false);
  });

  it("2 月末（平年は 28 日、うるう年は 29 日）", () => {
    expect(isLastDayOfMonthJst(new Date("2027-02-28T11:05:00Z"))).toBe(true);
    expect(isLastDayOfMonthJst(new Date("2028-02-28T11:05:00Z"))).toBe(false);
    expect(isLastDayOfMonthJst(new Date("2028-02-29T11:05:00Z"))).toBe(true);
  });

  it("UTC では末日でも JST では翌月 1 日なら false", () => {
    // 2026-11-30 23:00 UTC = 2026-12-01 08:00 JST
    expect(isLastDayOfMonthJst(new Date("2026-11-30T23:00:00Z"))).toBe(false);
  });
});

describe("lotteryTargetMonth", () => {
  it("JST の今月 + 4 か月", () => {
    expect(lotteryTargetMonth(new Date("2026-12-31T11:05:00Z"))).toEqual({
      year: 2027,
      month: 4,
    });
    expect(lotteryTargetMonth(new Date("2026-08-31T11:05:00Z"))).toEqual({
      year: 2026,
      month: 12,
    });
  });

  it("年をまたぐ（9 月 → 翌年 1 月）", () => {
    expect(lotteryTargetMonth(new Date("2027-09-30T11:05:00Z"))).toEqual({
      year: 2028,
      month: 1,
    });
  });
});
