import { describe, it, expect } from "vitest";
import { lotteryRatio, type LotteryCandidate } from "./types.js";

function candidate(overrides: Partial<LotteryCandidate> = {}): LotteryCandidate {
  return {
    facilityName: "深川スポーツセンター",
    roomName: "大体育室 半面",
    slotDate: "2027-04-03",
    timeBand: "afternoon",
    capacity: 2,
    applicants: 6,
    ...overrides,
  };
}

describe("lotteryRatio", () => {
  it("応募数 ÷ 枠数を返す", () => {
    expect(lotteryRatio(candidate({ capacity: 2, applicants: 6 }))).toBe(3);
    expect(lotteryRatio(candidate({ capacity: 4, applicants: 1 }))).toBe(0.25);
  });

  it("応募 0 件なら 0", () => {
    expect(lotteryRatio(candidate({ applicants: 0 }))).toBe(0);
  });

  it("枠数 0 は倍率を計算できないので null", () => {
    expect(lotteryRatio(candidate({ capacity: 0 }))).toBeNull();
  });
});
