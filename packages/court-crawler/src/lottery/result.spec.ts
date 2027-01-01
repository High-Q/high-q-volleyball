import { describe, it, expect } from "vitest";
import { classifyResultStatus, needsEveReminder, resultRowsIn, toResultRow } from "./result.js";
import type { LotteryResultRow, LotteryResultStatus } from "./types.js";

function row(monthDay: string, result: LotteryResultStatus, status = "（表記）"): LotteryResultRow {
  return { monthDay, time: "13:00～17:00", roomText: "深川スポーツセンター大体育室", status, result };
}

describe("classifyResultStatus", () => {
  it("対応表にない表記は unknown", () => {
    expect(classifyResultStatus("見たことのない表記")).toBe("unknown");
    expect(classifyResultStatus("")).toBe("unknown");
  });
});

describe("toResultRow", () => {
  it("画面の表記を残して状態を付ける（状態の列がなければ空の表記で unknown）", () => {
    expect(toResultRow({ monthDay: "04/17(土)", time: "13:00～17:00", roomText: "深川" })).toEqual({
      monthDay: "04/17(土)",
      time: "13:00～17:00",
      roomText: "深川",
      status: "",
      result: "unknown",
    });
  });
});

describe("resultRowsIn", () => {
  const target = { year: 2027, month: 4 };

  it("対象月の行だけを残す（年のない表記も対象月なら残す）", () => {
    const rows = [row("04/17(土)", "lost"), row("2027/04/29", "lost"), row("05/01(土)", "lost"), row("2026/04/04", "lost")];
    expect(resultRowsIn(rows, target).map((r) => r.monthDay)).toEqual(["04/17(土)", "2027/04/29"]);
  });

  it("取消済みの行は除く", () => {
    expect(resultRowsIn([row("04/17(土)", "unknown", "取消済")], target)).toEqual([]);
  });

  it("日付を読めない行は残して unknown にする", () => {
    const rows = resultRowsIn([row("（日付なし）", "lost")], target);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.result).toBe("unknown");
  });
});

describe("needsEveReminder", () => {
  it("当選で未申請の行があれば送る", () => {
    expect(needsEveReminder([row("04/17(土)", "won_requested"), row("04/24(土)", "won_pending")])).toBe(true);
  });

  it("読めない行があれば送る", () => {
    expect(needsEveReminder([row("04/17(土)", "lost"), row("04/24(土)", "unknown")])).toBe(true);
  });

  it("すべて申請済み・落選なら送らない", () => {
    expect(needsEveReminder([row("04/17(土)", "won_requested"), row("04/24(土)", "lost")])).toBe(false);
  });

  it("0 件なら送らない", () => {
    expect(needsEveReminder([])).toBe(false);
  });
});
