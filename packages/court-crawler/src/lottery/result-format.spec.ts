import { describe, it, expect } from "vitest";
import {
  formatResultDeadline,
  formatResultEveMessage,
  formatResultFailureMessage,
  formatResultFirstMessage,
  maskResultSlots,
} from "./format.js";
import { KOTO_BASE_URL } from "../adapters/koto-sports/config.js";
import type { LotteryResultRow, LotteryResultStatus } from "./types.js";

const target = { year: 2027, month: 4 };
/** 2027-01-07 24:00 JST（= 2027-01-07 15:00 UTC）。 */
const deadline = new Date("2027-01-07T15:00:00Z");

function row(
  monthDay: string,
  result: LotteryResultStatus,
  roomText = "深川スポーツセンター大体育室",
  status = "（表記）",
): LotteryResultRow {
  return { monthDay, time: "13:00～17:00", roomText, status, result };
}

describe("formatResultDeadline", () => {
  it("8 日 0:00 JST を「7 日 24:00」と書く（曜日つき）", () => {
    expect(formatResultDeadline(deadline)).toBe("1/7(木) 24:00");
  });
});

describe("formatResultFirstMessage", () => {
  it("当選・落選の枠と期限と、申請しないと無効になることを書く", () => {
    const text = formatResultFirstMessage({
      target,
      deadline,
      rows: [
        row("04/17(土)", "won_pending"),
        row("04/24(土)", "won_requested", "亀戸スポーツセンター大体育室"),
        row("04/29(木)", "lost", "亀戸スポーツセンター大体育室"),
      ],
    });
    expect(text).toContain("2027年4月分");
    expect(text).toContain("当選 2 件");
    expect(text).toContain("1/7(木) 24:00");
    expect(text).toContain("無効");
    expect(text).toContain("・4/17(土) 午後 深川（まだ申請していません）");
    expect(text).toContain("・4/24(土) 午後 亀戸（申請済み）");
    expect(text).toContain("【落選】\n・4/29(木) 午後 亀戸");
    expect(text).toContain("辞退は取り消しできません");
    expect(text).toContain(KOTO_BASE_URL);
  });

  it("当選がなければ「当選はありませんでした」と落選の枠を書く", () => {
    const text = formatResultFirstMessage({ target, deadline, rows: [row("04/17(土)", "lost")] });
    expect(text).toContain("当選はありませんでした");
    expect(text).toContain("・4/17(土) 午後 深川");
    expect(text).not.toContain("【当選】");
  });

  it("申込がなければその旨を書く", () => {
    const text = formatResultFirstMessage({ target, deadline, rows: [] });
    expect(text).toContain("この月の抽選の申込はありませんでした");
  });

  it("すべて申請済みなら、申請を促さずに申請済みと書く", () => {
    const text = formatResultFirstMessage({ target, deadline, rows: [row("04/17(土)", "won_requested")] });
    expect(text).toContain("すべて利用申請済み");
  });

  it("読み取れない表記は画面の表記のまま載せ、サイトで確かめるよう書く", () => {
    const text = formatResultFirstMessage({
      target,
      deadline,
      rows: [row("04/17(土)", "unknown", "深川スポーツセンター大体育室", "抽選済")],
    });
    expect(text).toContain("【読み取れない表記】");
    expect(text).toContain("・4/17(土) 午後 深川 … 状態「抽選済」");
    expect(text).toContain("サイトで確かめてください");
  });
});

describe("formatResultEveMessage", () => {
  it("明日が期限であることと、まだ申請していない当選と読めない行だけを書く", () => {
    const text = formatResultEveMessage({
      target,
      deadline,
      rows: [
        row("04/17(土)", "won_pending"),
        row("04/24(土)", "won_requested", "亀戸スポーツセンター大体育室"),
        row("04/29(木)", "unknown", "亀戸スポーツセンター大体育室", "抽選済"),
        row("04/10(土)", "lost"),
      ],
    });
    expect(text).toContain("明日 1/7(木) 24:00");
    expect(text).toContain("2027年4月分");
    expect(text).toContain("・4/17(土) 午後 深川");
    expect(text).toContain("・4/29(木) 午後 亀戸 … 状態「抽選済」");
    expect(text).not.toContain("4/24");
    expect(text).not.toContain("4/10");
    expect(text).toContain(KOTO_BASE_URL);
  });
});

describe("formatResultFailureMessage", () => {
  it("初日: 期限と失敗した段階とサイトで確かめることを書き、秘密を伏せる", () => {
    const text = formatResultFailureMessage({
      kind: "first",
      target,
      deadline,
      stage: "login",
      reason: "user-123 でログインできません",
      secrets: ["user-123"],
    });
    expect(text).toContain("2027年4月分");
    expect(text).toContain("段階: ログイン");
    expect(text).toContain("1/7(木) 24:00");
    expect(text).toContain("確かめてください");
    expect(text).toContain(KOTO_BASE_URL);
    expect(text).not.toContain("user-123");
  });

  it("前日: 明日が期限であることを書く", () => {
    const text = formatResultFailureMessage({
      kind: "eve",
      target,
      deadline,
      stage: "parse",
      reason: "表が見つかりません",
      secrets: [],
    });
    expect(text).toContain("明日 1/7(木) 24:00");
    expect(text).toContain("段階: 結果の読み取り");
  });
});

describe("maskResultSlots", () => {
  it("枠の行（・で始まる行）を伏せ、ほかの行は残す", () => {
    const text = formatResultFirstMessage({
      target,
      deadline,
      rows: [row("04/17(土)", "won_pending"), row("04/29(木)", "lost", "亀戸スポーツセンター大体育室")],
    });
    const masked = maskResultSlots(text);
    expect(masked).not.toContain("4/17");
    expect(masked).not.toContain("深川");
    expect(masked).not.toContain("亀戸");
    expect(masked).toContain("【当選】");
    expect(masked).toContain("1/7(木) 24:00");
  });
});
