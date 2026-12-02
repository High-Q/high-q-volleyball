import { describe, it, expect } from "vitest";
import {
  formatCandidateLine,
  formatFailureMessage,
  formatLotteryMessages,
  formatNoCandidatesMessage,
  MAX_BUBBLES,
} from "./format.js";
import { LINE_TEXT_MAX } from "../notify/line.js";
import type { LotteryCandidate } from "./types.js";

const noHoliday = () => false;
const target = { year: 2027, month: 4 };

function c(overrides: Partial<LotteryCandidate> = {}): LotteryCandidate {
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

describe("formatCandidateLine", () => {
  it("番号・日付(曜)・時間帯・施設の短い名前・応募数と枠数・倍率を 1 行にする", () => {
    expect(formatCandidateLine(c(), 1, noHoliday)).toBe(
      "1. 4/3(土) 午後 深川 応募6・枠2（3倍）",
    );
  });

  it("倍率は小数 2 桁まで", () => {
    expect(formatCandidateLine(c({ applicants: 1, capacity: 3 }), 2, noHoliday)).toBe(
      "2. 4/3(土) 午後 深川 応募1・枠3（0.33倍）",
    );
  });

  it("平日の祝日は曜日に「祝」を付ける", () => {
    const isHoliday = (ymd: string) => ymd === "2027-04-29";
    expect(
      formatCandidateLine(c({ slotDate: "2027-04-29", timeBand: "night" }), 3, isHoliday),
    ).toBe("3. 4/29(木・祝) 夜間 深川 応募6・枠2（3倍）");
  });

  it("施設マスタに無い施設は施設名をそのまま出す", () => {
    expect(formatCandidateLine(c({ facilityName: "未知の体育館" }), 1, noHoliday)).toContain(
      " 未知の体育館 ",
    );
  });
});

describe("formatLotteryMessages", () => {
  const ranked = [
    c({ slotDate: "2027-04-03" }),
    c({ slotDate: "2027-04-03", facilityName: "亀戸スポーツセンター" }),
    c({ slotDate: "2027-04-04", timeBand: "morning" }),
  ];
  const recommended = [ranked[0]!, ranked[2]!];

  it("1 つ目の吹き出しに対象月・締切・おすすめ（一覧の番号つき）・dry-run の注記がある", () => {
    const [first] = formatLotteryMessages({
      target,
      deadline: "12/31 中",
      ranked,
      recommended,
      isHoliday: noHoliday,
    });
    expect(first).toContain("2027年4月分");
    expect(first).toContain("締切: 12/31 中");
    expect(first).toContain("⭐ おすすめ（申込は 2 件まで）");
    expect(first).toContain("1. 4/3(土) 午後 深川");
    expect(first).toContain("3. 4/4(日) 午前 深川");
    expect(first).toContain("申込はしていません");
  });

  it("全件を並べ替えた順の番号で一覧にする", () => {
    const text = formatLotteryMessages({
      target,
      deadline: "12/31 中",
      ranked,
      recommended,
      isHoliday: noHoliday,
    }).join("\n");
    const list = text.slice(text.indexOf("候補一覧"));
    expect(list).toContain("1. 4/3(土) 午後 深川");
    expect(list).toContain("2. 4/3(土) 午後 亀戸");
    expect(list).toContain("3. 4/4(日) 午前 深川");
  });

  it("150 件は 5,000 字を超えるので吹き出しを分け、行の途中で切らずに全件入れる", () => {
    const many = Array.from({ length: 150 }, (_, i) =>
      c({
        slotDate: `2027-04-${String((i % 28) + 1).padStart(2, "0")}`,
        facilityName: i % 2 ? "深川北スポーツセンター" : "スポーツ会館",
        applicants: i,
        capacity: 3,
      }),
    );
    const bubbles = formatLotteryMessages({
      target,
      deadline: "12/31 中",
      ranked: many,
      recommended: many.slice(0, 2),
      isHoliday: noHoliday,
    });
    expect(bubbles.length).toBeGreaterThan(1);
    expect(bubbles.length).toBeLessThanOrEqual(MAX_BUBBLES);
    for (const b of bubbles) expect(b.length).toBeLessThanOrEqual(LINE_TEXT_MAX);
    const all = bubbles.join("\n");
    for (let n = 1; n <= 150; n++) {
      expect(all).toMatch(new RegExp(`(^|\\n)${n}\\. `));
    }
    expect(all).not.toContain("省略");
  });

  it("5 つの吹き出しに収まらないときは、最後に省略した件数を書く", () => {
    const huge = Array.from({ length: 1000 }, () => c());
    const bubbles = formatLotteryMessages({
      target,
      deadline: "12/31 中",
      ranked: huge,
      recommended: huge.slice(0, 2),
      isHoliday: noHoliday,
    });
    expect(bubbles).toHaveLength(MAX_BUBBLES);
    for (const b of bubbles) expect(b.length).toBeLessThanOrEqual(LINE_TEXT_MAX);
    expect(bubbles.at(-1)).toMatch(/ほか \d+ 件は省略/);
  });
});

describe("formatNoCandidatesMessage", () => {
  it("対象月と、読み取れた枠の数を書く", () => {
    const text = formatNoCandidatesMessage({ target, deadline: "12/31 中", scannedCells: 42 });
    expect(text).toContain("2027年4月分");
    expect(text).toContain("条件に合う枠がありませんでした");
    expect(text).toContain("42");
  });
});

describe("formatFailureMessage", () => {
  it("失敗した段階・理由・手で申し込むための入口 URL を書く", () => {
    const text = formatFailureMessage({ stage: "login", reason: "ログインに失敗", secrets: [] });
    expect(text).toContain("ログイン");
    expect(text).toContain("ログインに失敗");
    expect(text).toContain("https://yoyaku.koto-sports.net/");
  });

  it("理由に秘密情報（環境変数の値）が含まれていても伏せる", () => {
    const text = formatFailureMessage({
      stage: "navigate",
      reason: "fill 12345678 / pass-word! で失敗",
      secrets: ["12345678", "pass-word!", ""],
    });
    expect(text).not.toContain("12345678");
    expect(text).not.toContain("pass-word!");
    expect(text).toContain("***");
  });

  it("理由が長いときは切り詰める", () => {
    const text = formatFailureMessage({ stage: "parse", reason: "x".repeat(2000), secrets: [] });
    expect(text.length).toBeLessThan(600);
  });
});
