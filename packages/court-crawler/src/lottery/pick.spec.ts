import { describe, it, expect } from "vitest";
import { pickRecommendations } from "./pick.js";
import type { LotteryCandidate } from "./types.js";

function c(slotDate: string, facilityName = "深川スポーツセンター"): LotteryCandidate {
  return {
    facilityName,
    roomName: "大体育室 半面",
    slotDate,
    timeBand: "afternoon",
    capacity: 2,
    applicants: 2,
  };
}

describe("pickRecommendations", () => {
  it("2 件目は 1 件目と別の日の最上位（1 位と 2 位が同じ日なら 1 位と 3 位）", () => {
    const ranked = [
      c("2027-04-03"),
      c("2027-04-03", "亀戸スポーツセンター"),
      c("2027-04-04"),
    ];
    expect(pickRecommendations(ranked)).toEqual([ranked[0], ranked[2]]);
  });

  it("1 位と 2 位が別の日なら、そのまま 1 位と 2 位", () => {
    const ranked = [c("2027-04-03"), c("2027-04-04"), c("2027-04-10")];
    expect(pickRecommendations(ranked)).toEqual([ranked[0], ranked[1]]);
  });

  it("候補がすべて同じ日なら、同じ日の次点を 2 件目にする", () => {
    const ranked = [c("2027-04-03"), c("2027-04-03", "亀戸スポーツセンター")];
    expect(pickRecommendations(ranked)).toEqual([ranked[0], ranked[1]]);
  });

  it("候補が 1 件ならその 1 件だけ", () => {
    const ranked = [c("2027-04-03")];
    expect(pickRecommendations(ranked)).toEqual([ranked[0]]);
  });

  it("候補が 0 件なら空", () => {
    expect(pickRecommendations([])).toEqual([]);
  });
});
