import { describe, expect, it } from "vitest";
import {
  decideLotteryReply,
  parseLotteryReply,
  type LotteryCandidateView,
  type LotteryRoundView,
} from "../_shared/lottery-reply.ts";

// 2026-12-31 23:30 JST = 2026-12-31T14:30:00Z
const DEADLINE = new Date("2026-12-31T14:30:00Z");
const BEFORE = new Date("2026-12-31T11:10:00Z"); // 20:10 JST

function round(status: LotteryRoundView["status"]): LotteryRoundView {
  return { id: "r1", targetMonth: "2027-04-01", status, replyDeadlineAt: DEADLINE };
}

function cand(
  listNo: number,
  over: Partial<LotteryCandidateView> = {},
): LotteryCandidateView {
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

const CANDIDATES = [
  cand(1, { recommended: true }),
  cand(2, { slotDate: "2027-04-03", timeBand: "morning" }),
  cand(3, { recommended: true, slotDate: "2027-04-10", facilityName: "亀戸スポーツセンター" }),
];

function decide(
  text: string,
  r: LotteryRoundView | null,
  candidates = CANDIDATES,
  now = BEFORE,
) {
  return decideLotteryReply({ reply: parseLotteryReply(text), round: r, candidates, now, dryRun: false });
}

describe("decideLotteryReply: 返信待ちの回", () => {
  it("OK はおすすめを承認し、申込ジョブを起動する（申し込む枠を返事で示す）", () => {
    const d = decide("OK", round("pending"));
    expect(d.action).toBe("approve");
    if (d.action !== "approve") return;
    expect(d.candidateIds).toEqual(["c1", "c3"]);
    expect(d.reply).toContain("4/3(土) 午後 深川");
    expect(d.reply).toContain("4/10(土) 午後 亀戸");
  });

  it("番号で選ぶと、その候補を承認する", () => {
    const d = decide("2", round("pending"));
    expect(d).toMatchObject({ action: "approve", candidateIds: ["c2"] });
  });

  it("NG は申し込まないとして記録する", () => {
    const d = decide("NG", round("pending"));
    expect(d.action).toBe("decline");
    expect(d.reply).toContain("申し込みません");
  });

  it("一覧にない番号は、記録せず理由を返事する", () => {
    const d = decide("3,25", round("pending"));
    expect(d.action).toBe("reply");
    expect(d.reply).toContain("25");
    expect(d.reply).toContain("1〜3");
  });

  it("0 番も一覧にないので受け付けない", () => {
    expect(decide("0", round("pending")).action).toBe("reply");
  });

  it("3 件以上は、記録せず 2 件までと返事する", () => {
    const d = decide("1,2,3", round("pending"));
    expect(d.action).toBe("reply");
    expect(d.reply).toContain("2 件まで");
  });

  it("分からない返信には書き方を案内する（期限つき）", () => {
    const d = decide("よろしく", round("pending"));
    expect(d.action).toBe("reply");
    expect(d.reply).toContain("OK");
    expect(d.reply).toContain("NG");
    expect(d.reply).toContain("12/31 23:30");
  });

  it("おすすめがない（候補 0 件）の月の OK は、記録せずその旨を返事する", () => {
    const d = decide("OK", round("pending"), []);
    expect(d.action).toBe("reply");
  });
});

describe("decideLotteryReply: 申し込まないの回", () => {
  it("番号の返信で承認に切り替える", () => {
    expect(decide("1", round("declined"))).toMatchObject({ action: "approve", candidateIds: ["c1"] });
  });

  it("もう一度 NG なら、記録せず受付済みと返事する", () => {
    const d = decide("NG", round("declined"));
    expect(d.action).toBe("reply");
    expect(d.reply).toContain("受付済み");
  });
});

describe("decideLotteryReply: 承認済みの回", () => {
  const approved = [
    cand(1, { recommended: true, applyStatus: "applied" }),
    cand(2),
    cand(3, { recommended: true, applyStatus: "approved", slotDate: "2027-04-10" }),
  ];

  it("別の番号が来ても選び直さず、申込状況を返事して、終わっていない候補があれば起動し直す", () => {
    const d = decide("2", round("approved"), approved);
    expect(d).toMatchObject({ action: "status", dispatch: true });
    expect(d.reply).toContain("申込済み");
    expect(d.reply).toContain("申込待ち");
  });

  it("申込中のまま残った候補があっても起動し直す（ジョブが申込一覧で片付ける）", () => {
    const leftover = [cand(1, { applyStatus: "applying" })];
    expect(decide("OK", round("approved"), leftover)).toMatchObject({ action: "status", dispatch: true });
  });

  it("全部終わっていれば起動し直さない", () => {
    const done = [cand(1, { applyStatus: "applied" }), cand(3, { applyStatus: "failed" })];
    expect(decide("OK", round("approved"), done)).toMatchObject({ action: "status", dispatch: false });
  });

  it("NG は取り消せないと返事する（取消はスポーツネットで）", () => {
    const d = decide("NG", round("approved"), approved);
    expect(d.action).toBe("status");
    expect(d.reply).toContain("取り消せません");
  });
});

describe("decideLotteryReply: 期限と回", () => {
  it("期限を過ぎた返信は記録せず、受付を終えたと返事する", () => {
    const d = decide("OK", round("pending"), CANDIDATES, new Date("2026-12-31T14:31:00Z"));
    expect(d.action).toBe("reply");
    expect(d.reply).toContain("受付を終えました");
  });

  it("期限ちょうど（23:30:00）は受付外", () => {
    expect(decide("OK", round("pending"), CANDIDATES, DEADLINE).action).toBe("reply");
  });

  it("承認済みの回でも、期限後は起動し直さない", () => {
    const d = decide("OK", round("approved"), [cand(1, { applyStatus: "approved" })], DEADLINE);
    expect(d.action).toBe("reply");
  });

  it("受付中の回がなければ、その旨を返事する", () => {
    const d = decide("OK", null);
    expect(d.action).toBe("reply");
    expect(d.reply).toContain("受け付けている抽選はありません");
  });
});
