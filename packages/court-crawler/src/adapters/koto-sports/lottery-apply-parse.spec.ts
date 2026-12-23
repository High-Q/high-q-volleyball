import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { findCancelRowIndex, findLotteryCell, parseReservationTable } from "./lottery-apply-parse.js";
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

  it("申込の行を、日付・時間・室場名・申込状態で読む（行の間の隠し項目は無視）", () => {
    expect(parseReservationTable(fixture("lottery-applied-list.html"))).toEqual([
      {
        monthDay: "04/10(土)",
        time: "13:00～ 17:00",
        roomText: "スポーツ会館大体育室 半面（最小：半面）",
        status: "申込中",
      },
      {
        monthDay: "04/24(土)",
        time: "18:00～ 21:30",
        roomText: "深川北スポーツセンター大体育室 半面（最小：半面）",
        status: "申込中",
      },
    ]);
  });

  it("読んだ行は、申し込んだ枠と照合できる", () => {
    const rows = parseReservationTable(fixture("lottery-applied-list.html"));
    const applied = {
      facilityName: "深川北スポーツセンター",
      roomName: "大体育室",
      slotDate: "2027-04-24",
      timeBand: "night" as const,
    };
    expect(rows.some((r) => sameSlot(applied, r))).toBe(true);
    expect(rows.some((r) => sameSlot({ ...applied, timeBand: "afternoon" }, r))).toBe(false);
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

describe("findLotteryCell（抽選申込状況の表）", () => {
  const html = fixture("lottery-20270403.html");

  it("施設・室場・時間帯から、押すセルの id と応募数・枠数を返す", () => {
    expect(
      findLotteryCell(html, { facilityName: "深川スポーツセンター", roomName: "大体育室", timeBand: "afternoon" }),
    ).toEqual({ id: "button_4_3", applicants: 5, capacity: 2 });
    expect(
      findLotteryCell(html, { facilityName: "有明スポーツセンター", roomName: "大体育室", timeBand: "night" }),
    ).toEqual({ id: "button_6_5", applicants: 0, capacity: 2 });
  });

  it("同じ施設の小体育室と取り違えない", () => {
    expect(
      findLotteryCell(html, { facilityName: "スポーツ会館", roomName: "大体育室", timeBand: "morning" }),
    ).toEqual({ id: "button_2_1", applicants: 2, capacity: 2 });
  });

  it("枠のない（Ｘ の）セル・ない施設は null", () => {
    expect(
      findLotteryCell(html, { facilityName: "有明スポーツセンター", roomName: "大体育室", timeBand: "morning" }),
    ).toBeNull();
    expect(
      findLotteryCell(html, { facilityName: "新しいセンター", roomName: "大体育室", timeBand: "afternoon" }),
    ).toBeNull();
  });
});

describe("findCancelRowIndex（申込一覧の取消ボタンの行）", () => {
  const html = fixture("lottery-applied-list.html");
  const [first, second] = parseReservationTable(html);

  it("取り消す申込の行の位置（tbody の tr の順）を返す", () => {
    expect(findCancelRowIndex(html, first!)).toBe(0);
    expect(findCancelRowIndex(html, second!)).toBe(1);
  });

  it("一覧にない申込は null", () => {
    expect(findCancelRowIndex(html, { ...first!, monthDay: "04/03(土)" })).toBeNull();
  });

  it("取消ボタンのない行は null", () => {
    const noButton = html.replace(/<input type="button"[^>]*value="取消"[^>]*>/, "");
    expect(findCancelRowIndex(noButton, first!)).toBeNull();
  });
});

describe("parseReservationTable（取消の確認画面）", () => {
  it("取り消す 1 件を読み、一覧の行と同じ申込だと分かる", async () => {
    const { sameApplication } = await import("../../lottery/applied.js");
    const rows = parseReservationTable(fixture("lottery-cancel-conf.html"));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ monthDay: "04/10(土)", roomText: "スポーツ会館大体育室 半面（最小：半面）" });
    const [listRow] = parseReservationTable(fixture("lottery-applied-list.html"));
    expect(sameApplication(listRow!, rows[0]!)).toBe(true);
  });
});
