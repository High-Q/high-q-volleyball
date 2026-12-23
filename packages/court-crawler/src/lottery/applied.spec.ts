import { describe, it, expect } from "vitest";
import { activeApplicationsIn, appliedSlotLabel, isActiveApplication } from "./applied.js";
import type { SlotView } from "./types.js";

const TARGET = { year: 2027, month: 4 };

function row(over: Partial<SlotView> = {}): SlotView {
  return {
    monthDay: "04/17(土)",
    time: "13:00～ 17:00",
    roomText: "深川スポーツセンター大体育室 半面（最小：半面）",
    status: "申込中",
    ...over,
  };
}

describe("isActiveApplication", () => {
  it("申込状態に「取消」を含む行は有効でない", () => {
    expect(isActiveApplication(row())).toBe(true);
    expect(isActiveApplication(row({ status: "取消済" }))).toBe(false);
    expect(isActiveApplication(row({ status: "取り消し" }))).toBe(false);
  });

  it("申込状態の列がない行（申込内容確認など）は有効とみなす", () => {
    const { status: _status, ...noStatus } = row();
    expect(isActiveApplication(noStatus)).toBe(true);
  });
});

describe("activeApplicationsIn", () => {
  it("対象月の有効な申込だけを返す（ほかの月・取消済みは除く）", () => {
    const rows = [
      row(),
      row({ monthDay: "05/01(土)" }),
      row({ monthDay: "04/24(土)", status: "取消済" }),
      row({ monthDay: "2027/04/29" }),
      row({ monthDay: "2026/04/29" }),
      row({ monthDay: "読めない" }),
    ];
    expect(activeApplicationsIn(rows, TARGET).map((r) => r.monthDay)).toEqual(["04/17(土)", "2027/04/29"]);
  });
});

describe("appliedSlotLabel", () => {
  it("`4/17(土) 午後 深川` の形にする", () => {
    expect(appliedSlotLabel(row())).toBe("4/17(土) 午後 深川");
    expect(
      appliedSlotLabel(row({ monthDay: "04/24(土)", time: "18:00～21:30", roomText: "深川北スポーツセンター大体育室 半面" })),
    ).toBe("4/24(土) 夜間 深川北");
    expect(appliedSlotLabel(row({ time: "09:00～12:00", roomText: "スポーツ会館大体育室" }))).toBe("4/17(土) 午前 会館");
  });

  it("知らない施設・時間はそのままの表記を使う", () => {
    expect(appliedSlotLabel(row({ roomText: "新しいセンター大体育室", time: "10:00～12:00" }))).toBe(
      "4/17(土) 10:00～12:00 新しいセンター大体育室",
    );
  });
});
