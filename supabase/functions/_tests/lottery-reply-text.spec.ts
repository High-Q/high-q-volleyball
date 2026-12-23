import { describe, expect, it } from "vitest";
import {
  KOTO_BASE_URL,
  approvedText,
  decideLotteryReply,
  dispatchFailedText,
  parseLotteryReply,
  recordFailedText,
  slotLabel,
  statusText,
  type LotteryCandidateView,
} from "../_shared/lottery-reply.ts";

function cand(listNo: number, over: Partial<LotteryCandidateView> = {}): LotteryCandidateView {
  return {
    id: `c${listNo}`,
    listNo,
    facilityName: "深川スポーツセンター",
    roomName: "大体育室",
    slotDate: "2027-04-03",
    timeBand: "afternoon",
    recommended: false,
    applyStatus: "notified",
    ...over,
  };
}

describe("slotLabel", () => {
  it("日付（曜日）・時間帯・施設の短い呼び名", () => {
    expect(slotLabel(cand(1))).toBe("4/3(土) 午後 深川");
    expect(slotLabel(cand(1, { slotDate: "2027-04-29", timeBand: "night", facilityName: "スポーツ会館" }))).toBe(
      "4/29(木) 夜間 会館",
    );
  });

  it("知らない施設名はそのまま出す", () => {
    expect(slotLabel(cand(1, { facilityName: "新しいセンター", timeBand: "morning" }))).toBe(
      "4/3(土) 午前 新しいセンター",
    );
  });
});

describe("approvedText", () => {
  it("選んだ枠をすべて番号つきで書き、半面であることを示す", () => {
    const text = approvedText(
      [cand(1), cand(3, { slotDate: "2027-04-10", facilityName: "亀戸スポーツセンター" })],
      false,
    );
    expect(text).toContain("1. 4/3(土) 午後 深川（半面）");
    expect(text).toContain("3. 4/10(土) 午後 亀戸（半面）");
    expect(text).toContain("2 件");
    expect(text).not.toContain("dry-run");
  });

  it("いま申し込んである枠のうち、この内容にないものは取り消すことを書く（置き換え）", () => {
    expect(approvedText([cand(1)], false)).toContain("この内容にないものは取り消します");
  });

  it("dry-run の設定なら、申込はしないことを書く", () => {
    expect(approvedText([cand(1)], true)).toContain("dry-run");
  });
});

describe("statusText", () => {
  it("承認した候補だけを状況つきで並べる（未承認の候補は出さない）", () => {
    const text = statusText(
      [
        cand(1, { applyStatus: "applied" }),
        cand(2),
        cand(3, { applyStatus: "failed", slotDate: "2027-04-10" }),
      ],
      false,
    );
    expect(text).toContain("1. 4/3(土) 午後 深川 → 申込済み");
    expect(text).toContain("3. 4/10(土) 午後 深川 → 失敗");
    expect(text).not.toContain("2. ");
    expect(text).not.toContain("再開");
  });

  it("再開するときはその旨を書く", () => {
    expect(statusText([cand(1, { applyStatus: "approved" })], true)).toContain("再開します");
  });
});

describe("失敗の返事", () => {
  it("記録の失敗・起動の失敗には、手で申し込むための入口 URL がある", () => {
    expect(recordFailedText()).toContain(KOTO_BASE_URL);
    expect(dispatchFailedText()).toContain(KOTO_BASE_URL);
    expect(dispatchFailedText()).toContain("もう一度何か送ると再開");
  });
});

describe("返事の期限の表記", () => {
  it("JST で書く（UTC 14:30 → 12/31 23:30）", () => {
    const d = decideLotteryReply({
      reply: parseLotteryReply("?"),
      round: {
        id: "r1",
        targetMonth: "2027-04-01",
        status: "pending",
        replyDeadlineAt: new Date("2026-12-31T14:30:00Z"),
      },
      candidates: [],
      now: new Date("2026-12-31T00:00:00Z"),
      dryRun: false,
    });
    expect(d.reply).toContain("期限: 12/31 23:30");
  });
});

describe("秘密を含めない", () => {
  it("どの返事も入力（候補・期限）以外の値を含まない", () => {
    // 返事の文面は引数と定数だけから作る。環境変数の値を受け取らないことを、型と中身で確かめる。
    const texts = [
      approvedText([cand(1)], false),
      statusText([cand(1, { applyStatus: "approved" })], true),
      recordFailedText(),
      dispatchFailedText(),
    ];
    for (const t of texts) {
      expect(t).not.toMatch(/token|secret|Bearer|ghp_|github_pat_/i);
    }
  });
});
