import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseReservationTable } from "./lottery-apply-parse.js";
import { sameSlot } from "../../run/lottery-apply.js";

function fixture(name: string): string {
  return readFileSync(
    fileURLToPath(new URL(`./__fixtures__/${name}`, import.meta.url)),
    "utf-8",
  );
}

describe("parseReservationTable（申込内容確認）", () => {
  it("日付・時間・室場名（半面）を見出しの列どおりに読む", () => {
    const rows = parseReservationTable(fixture("lottery-apply-conf.html"));
    expect(rows).toEqual([
      {
        monthDay: "04/03(土)",
        time: "09:00～12:00",
        roomText: "スポーツ会館大体育室 半面（最小：半面）",
      },
    ]);
  });

  it("読んだ行は、選んだ枠（半面）と照合できる", () => {
    const [row] = parseReservationTable(fixture("lottery-apply-conf.html"));
    const candidate = {
      facilityName: "スポーツ会館",
      roomName: "大体育室",
      slotDate: "2027-04-03",
      timeBand: "morning" as const,
    };
    expect(sameSlot(candidate, row!, { requireHalf: true })).toBe(true);
    expect(sameSlot({ ...candidate, timeBand: "afternoon" }, row!)).toBe(false);
  });
});

describe("parseReservationTable（申込一覧）", () => {
  it("申込が 0 件の一覧は 0 行", () => {
    expect(parseReservationTable(fixture("lottery-applied-list-empty.html"))).toEqual([]);
  });
});

describe("parseReservationTable（形の違う HTML）", () => {
  it("表がなければ 0 行", () => {
    expect(parseReservationTable("<html><body><p>エラー</p></body></html>")).toEqual([]);
  });

  it("見出しに日付・時間・室場名がそろっていない表は読まない", () => {
    const html = `<table class="reservation"><thead><tr><th>日付</th><th>種目</th></tr></thead>
      <tbody><tr><td>04/03(土)</td><td>バレーボール</td></tr></tbody></table>`;
    expect(parseReservationTable(html)).toEqual([]);
  });

  it("列の並びが違っても見出しで読む", () => {
    const html = `<table class="reservation"><thead><tr><th>室場名</th><th>時間</th><th>日付</th></tr></thead>
      <tbody><tr><td>亀戸スポーツセンター<br>大体育室 半面</td><td>18:00～21:30</td><td>2027/04/10</td></tr></tbody></table>`;
    expect(parseReservationTable(html)).toEqual([
      { monthDay: "2027/04/10", time: "18:00～21:30", roomText: "亀戸スポーツセンター 大体育室 半面" },
    ]);
  });
});
