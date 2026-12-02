import { describe, it, expect } from "vitest";
import { rankLotteryCandidates } from "./rank.js";
import type { LotteryCandidate } from "./types.js";

const noHoliday = () => false;

// 2027-04: 3(土) 4(日) 10(土) 11(日) 29(木・祝)
function c(overrides: Partial<LotteryCandidate> = {}): LotteryCandidate {
  return {
    facilityName: "深川スポーツセンター",
    roomName: "大体育室 半面",
    slotDate: "2027-04-03",
    timeBand: "afternoon",
    capacity: 2,
    applicants: 2,
    ...overrides,
  };
}

function keys(list: LotteryCandidate[]): string[] {
  return list.map((x) => `${x.slotDate} ${x.timeBand} ${x.facilityName}`);
}

describe("rankLotteryCandidates", () => {
  it("時間帯が最優先（倍率の低い午前より、倍率の高い午後が上）", () => {
    const morning = c({ timeBand: "morning", applicants: 0 });
    const afternoon = c({ timeBand: "afternoon", applicants: 10 });
    const night = c({ timeBand: "night", applicants: 0 });
    expect(rankLotteryCandidates([night, morning, afternoon], noHoliday)).toEqual([
      afternoon,
      morning,
      night,
    ]);
  });

  it("同じ時間帯なら倍率の低い順", () => {
    const high = c({ applicants: 8 }); // 4 倍
    const low = c({ applicants: 1, slotDate: "2027-04-04" }); // 0.5 倍
    expect(rankLotteryCandidates([high, low], noHoliday)).toEqual([low, high]);
  });

  it("倍率も同じなら 土 → 日 → 祝日", () => {
    const sat = c({ slotDate: "2027-04-10" });
    const sun = c({ slotDate: "2027-04-04" });
    const holiday = c({ slotDate: "2027-04-29" });
    const isHoliday = (ymd: string) => ymd === "2027-04-29";
    expect(rankLotteryCandidates([holiday, sun, sat], isHoliday)).toEqual([
      sat,
      sun,
      holiday,
    ]);
  });

  it("日曜に重なる祝日は日曜として数える（平日の祝日より上）", () => {
    const sundayHoliday = c({ slotDate: "2027-04-11" });
    const weekdayHoliday = c({ slotDate: "2027-04-29" });
    const isHoliday = (ymd: string) => ymd === "2027-04-11" || ymd === "2027-04-29";
    expect(rankLotteryCandidates([weekdayHoliday, sundayHoliday], isHoliday)).toEqual([
      sundayHoliday,
      weekdayHoliday,
    ]);
  });

  it("時間帯・倍率・曜日が同じなら施設の優先順（深川 → 亀戸 → 深川北 → 有明 → 会館）", () => {
    const names = [
      "スポーツ会館",
      "有明スポーツセンター",
      "深川北スポーツセンター",
      "亀戸スポーツセンター",
      "深川スポーツセンター",
    ];
    const list = names.map((facilityName) => c({ facilityName }));
    expect(rankLotteryCandidates(list, noHoliday).map((x) => x.facilityName)).toEqual(
      [...names].reverse(),
    );
  });

  it("すべて同じなら日付の早い順", () => {
    const later = c({ slotDate: "2027-04-10" });
    const earlier = c({ slotDate: "2027-04-03" });
    expect(rankLotteryCandidates([later, earlier], noHoliday)).toEqual([earlier, later]);
  });

  it("同じ入力なら並びの入れ方に関係なく同じ順序を返す", () => {
    const list = [
      c({ slotDate: "2027-04-04", timeBand: "night", applicants: 3 }),
      c({ slotDate: "2027-04-03", facilityName: "亀戸スポーツセンター" }),
      c({ slotDate: "2027-04-10", timeBand: "morning" }),
      c({ slotDate: "2027-04-03" }),
    ];
    const a = keys(rankLotteryCandidates(list, noHoliday));
    const b = keys(rankLotteryCandidates([...list].reverse(), noHoliday));
    expect(a).toEqual(b);
  });

  it("入力の配列は書き換えない", () => {
    const list = [c({ applicants: 9 }), c({ applicants: 1 })];
    const copy = [...list];
    rankLotteryCandidates(list, noHoliday);
    expect(list).toEqual(copy);
  });
});
