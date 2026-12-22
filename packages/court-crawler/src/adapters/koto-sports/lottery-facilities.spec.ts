import { describe, it, expect } from "vitest";
import {
  LOTTERY_FACILITIES,
  facilityPriority,
  findLotteryFacility,
  isClosedOn,
} from "./lottery-facilities.js";
import { KOTO_TARGET_FACILITIES } from "./config.js";

describe("LOTTERY_FACILITIES", () => {
  it("空き枠 crawl の対象 6 施設と同じ施設を持つ", () => {
    expect(LOTTERY_FACILITIES.map((f) => f.name).sort()).toEqual(
      [...KOTO_TARGET_FACILITIES].sort(),
    );
  });

  it("並び（優先順）は徒歩分数の短い順、同じ分数なら利用料の安い順", () => {
    const sorted = [...LOTTERY_FACILITIES].sort(
      (a, b) => a.walkMinutes - b.walkMinutes || a.halfCourtFeeYen - b.halfCourtFeeYen,
    );
    expect(LOTTERY_FACILITIES.map((f) => f.name)).toEqual(sorted.map((f) => f.name));
  });

  it("オーナー確定の順: 深川 → 亀戸 → 深川北 → 有明 → スポーツ会館", () => {
    expect(LOTTERY_FACILITIES.slice(0, 5).map((f) => f.shortName)).toEqual([
      "深川",
      "亀戸",
      "深川北",
      "有明",
      "会館",
    ]);
  });
});

describe("facilityPriority", () => {
  it("優先順の位置を返す（小さいほど優先）", () => {
    expect(facilityPriority("深川スポーツセンター")).toBe(0);
    expect(facilityPriority("スポーツ会館")).toBe(4);
  });

  it("未知の施設は最後に回す", () => {
    expect(facilityPriority("未知の体育館")).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("isClosedOn", () => {
  const higashisuna = findLotteryFacility("東砂スポーツセンター");

  it("東砂は 2026-10-01 以降を休館とみなす（再開日は未定）", () => {
    expect(higashisuna).toBeDefined();
    expect(isClosedOn(higashisuna!, "2026-09-30")).toBe(false);
    expect(isClosedOn(higashisuna!, "2026-10-01")).toBe(true);
    expect(isClosedOn(higashisuna!, "2027-04-03")).toBe(true);
  });

  it("休館期間の終わりがあれば、その日までを休館とする", () => {
    const f = { ...higashisuna!, closure: { from: "2027-01-01", until: "2027-01-31" } };
    expect(isClosedOn(f, "2027-01-31")).toBe(true);
    expect(isClosedOn(f, "2027-02-01")).toBe(false);
  });

  it("休館期間がない施設は休館ではない", () => {
    expect(isClosedOn(findLotteryFacility("深川スポーツセンター")!, "2027-04-03")).toBe(false);
  });
});
