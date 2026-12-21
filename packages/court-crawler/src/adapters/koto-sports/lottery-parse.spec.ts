import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseLotteryCells } from "./lottery-parse.js";

function fixture(name: string): string {
  return readFileSync(
    fileURLToPath(new URL(`./__fixtures__/${name}`, import.meta.url)),
    "utf-8",
  );
}

describe("parseLotteryCells", () => {
  it("表示日の枠を「応募数/枠数」で読み取り、Ｘ のセルは除く（4/3）", () => {
    const cells = parseLotteryCells(fixture("lottery-20270403.html"));
    // 会館 大 午前 / 会館 小 午前 / 深川 ×3 / 亀戸 ×3 / 有明 夜間 = 9 枠
    expect(cells).toHaveLength(9);
    expect(cells.every((c) => c.slotDate === "2027-04-03")).toBe(true);
    expect(cells).toContainEqual({
      facilityName: "深川スポーツセンター",
      roomName: "大体育室",
      slotDate: "2027-04-03",
      timeBand: "afternoon",
      applicants: 5,
      capacity: 2,
    });
    expect(cells).toContainEqual({
      facilityName: "有明スポーツセンター",
      roomName: "大体育室",
      slotDate: "2027-04-03",
      timeBand: "night",
      applicants: 0,
      capacity: 2,
    });
  });

  it("小体育室も室場名どおりに読む（絞り込みは後段）", () => {
    const cells = parseLotteryCells(fixture("lottery-20270403.html"));
    expect(cells).toContainEqual({
      facilityName: "スポーツ会館",
      roomName: "小体育室",
      slotDate: "2027-04-03",
      timeBand: "morning",
      applicants: 1,
      capacity: 1,
    });
  });

  it("列の見出しの時刻で時間帯を対応づける（4/17 深川北 6/2・1/2・0/2）", () => {
    const cells = parseLotteryCells(fixture("lottery-20270417.html")).filter(
      (c) => c.facilityName === "深川北スポーツセンター",
    );
    expect(cells.map((c) => [c.timeBand, c.applicants, c.capacity])).toEqual([
      ["morning", 6, 2],
      ["afternoon", 1, 2],
      ["night", 0, 2],
    ]);
  });

  it("休館中の施設（東砂）は全部 Ｘ なので 1 件も出ない", () => {
    for (const name of [
      "lottery-20270403.html",
      "lottery-20270410.html",
      "lottery-20270417.html",
    ]) {
      const cells = parseLotteryCells(fixture(name));
      expect(cells.some((c) => c.facilityName === "東砂スポーツセンター")).toBe(false);
    }
  });

  it("ほとんど Ｘ の日でも、枠のあるセルだけを読む（4/10 有明 午前のみ）", () => {
    expect(parseLotteryCells(fixture("lottery-20270410.html"))).toEqual([
      {
        facilityName: "有明スポーツセンター",
        roomName: "大体育室",
        slotDate: "2027-04-10",
        timeBand: "morning",
        applicants: 1,
        capacity: 2,
      },
    ]);
  });

  it("表がない・表示日がない HTML では 0 件", () => {
    expect(parseLotteryCells("<html><body><p>抽選申込受付中</p></body></html>")).toEqual([]);
    const noDate = fixture("lottery-20270403.html").replace(/令和09年04月03日/g, "");
    expect(parseLotteryCells(noDate)).toEqual([]);
  });

  it("見出しの時刻が 3 区分に当たらない列は timeBand: null", () => {
    const html = fixture("lottery-20270403.html").replace(
      "13:00<br>～<br>17:00",
      "12:00<br>～<br>17:00",
    );
    const afternoon = parseLotteryCells(html).filter(
      (c) => c.facilityName === "深川スポーツセンター" && c.applicants === 5,
    );
    expect(afternoon.map((c) => c.timeBand)).toEqual([null]);
  });
});
