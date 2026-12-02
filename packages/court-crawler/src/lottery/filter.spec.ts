import { describe, it, expect } from "vitest";
import { filterLotteryCandidates, type LotteryCell } from "./filter.js";

const noHoliday = () => false;

function cell(overrides: Partial<LotteryCell> = {}): LotteryCell {
  return {
    facilityName: "深川スポーツセンター",
    roomName: "大体育室 半面",
    slotDate: "2027-04-03", // 土曜
    timeBand: "afternoon",
    capacity: 2,
    applicants: 6,
    ...overrides,
  };
}

describe("filterLotteryCandidates", () => {
  it("土日祝・3 時間帯・大体育室 半面・営業中の施設の枠を候補にする", () => {
    const cells = [
      cell({ slotDate: "2027-04-03", timeBand: "morning" }), // 土
      cell({ slotDate: "2027-04-04", timeBand: "afternoon" }), // 日
      cell({ slotDate: "2027-04-03", timeBand: "night" }),
    ];
    expect(filterLotteryCandidates(cells, noHoliday)).toEqual(cells);
  });

  it("平日の枠は除く。平日でも祝日なら残す", () => {
    const weekday = cell({ slotDate: "2027-04-05" }); // 月
    const holiday = cell({ slotDate: "2027-04-29" }); // 木・昭和の日
    const isHoliday = (ymd: string) => ymd === "2027-04-29";
    expect(filterLotteryCandidates([weekday, holiday], isHoliday)).toEqual([holiday]);
  });

  it("つなぎ区分（午前・午後 / 午後・夜間 / 全日）は除く", () => {
    expect(filterLotteryCandidates([cell({ timeBand: null })], noHoliday)).toEqual([]);
  });

  it("大体育室 半面 以外の室場は除く", () => {
    const cells = [
      cell({ roomName: "大体育室 全面" }),
      cell({ roomName: "小体育室" }),
    ];
    expect(filterLotteryCandidates(cells, noHoliday)).toEqual([]);
  });

  it("休館期間中の施設は除く（東砂は 2026-10-01 から休館）", () => {
    const cells = [cell({ facilityName: "東砂スポーツセンター" })];
    expect(filterLotteryCandidates(cells, noHoliday)).toEqual([]);
  });

  it("施設マスタに無い施設は除く", () => {
    expect(
      filterLotteryCandidates([cell({ facilityName: "未知の体育館" })], noHoliday),
    ).toEqual([]);
  });

  it("枠数 0 の枠は倍率を計算できないので除く", () => {
    expect(filterLotteryCandidates([cell({ capacity: 0 })], noHoliday)).toEqual([]);
  });
});
