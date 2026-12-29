import { describe, it, expect } from "vitest";
import {
  formatCandidateLine,
  formatApplyFailureMessage,
  formatApplyResultMessage,
  formatFailureMessage,
  formatLotteryMessages,
  formatNoCandidatesMessage,
  formatReminderMessage,
  formatRoundStatusMessage,
  formatSiteClosedMessage,
  formatUnfinishedMessage,
  maskCurrentApplications,
  MAX_BUBBLES,
} from "./format.js";
import { LINE_TEXT_MAX } from "../notify/line.js";
import type { LotteryCandidate } from "./types.js";
import type { StoredCandidate } from "../store/lottery-store.js";

const noHoliday = () => false;
const target = { year: 2027, month: 4 };
const REPLY = { deadline: "12/31 23:30", resent: false };

function c(overrides: Partial<LotteryCandidate> = {}): LotteryCandidate {
  return {
    facilityName: "深川スポーツセンター",
    roomName: "大体育室",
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

  it("1 つ目の吹き出しに対象月・締切・おすすめ（一覧の番号つき）・返信の書き方と期限がある", () => {
    const [first] = formatLotteryMessages({
      target,
      deadline: "12/31 中",
      ranked,
      recommended,
      isHoliday: noHoliday,
      reply: REPLY,
    });
    expect(first).toContain("2027年4月分");
    expect(first).toContain("締切: 12/31 中");
    expect(first).toContain("⭐ おすすめ（申込は 2 件まで）");
    expect(first).toContain("1. 4/3(土) 午後 深川");
    expect(first).toContain("3. 4/4(日) 午前 深川");
    expect(first).toContain("OK");
    expect(first).toContain("1,3");
    expect(first).toContain("NG");
    expect(first).toContain("返信の期限: 12/31 23:30");
    expect(first).not.toContain("番号はこの一覧のもの");
  });

  it("送り直しの一覧は、番号がこの一覧のものであることを先頭に書く", () => {
    const [first] = formatLotteryMessages({
      target,
      deadline: "12/31 中",
      ranked,
      recommended,
      isHoliday: noHoliday,
      reply: { deadline: "12/31 23:30", resent: true },
    });
    expect(first!.split("\n").slice(0, 3).join("\n")).toContain("番号はこの一覧のもの");
  });

  it("保存に失敗したとき（reply: null）は、返信での申込が使えないことと入口 URL を書く", () => {
    const [first] = formatLotteryMessages({
      target,
      deadline: "12/31 中",
      ranked,
      recommended,
      isHoliday: noHoliday,
      reply: null,
    });
    expect(first).toContain("返信での申込が使えません");
    expect(first).toContain("https://yoyaku.koto-sports.net/");
    expect(first).not.toContain("返信の期限");
  });

  it("全件を並べ替えた順の番号で一覧にする", () => {
    const text = formatLotteryMessages({
      target,
      deadline: "12/31 中",
      ranked,
      recommended,
      isHoliday: noHoliday,
      reply: REPLY,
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
      reply: REPLY,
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
      reply: REPLY,
    });
    expect(bubbles).toHaveLength(MAX_BUBBLES);
    for (const b of bubbles) expect(b.length).toBeLessThanOrEqual(LINE_TEXT_MAX);
    expect(bubbles.at(-1)).toMatch(/ほか \d+ 件は省略/);
  });
});

describe("formatLotteryMessages: いまの申込", () => {
  const ranked = [c()];
  const base = { target, deadline: "12/31 中", ranked, recommended: ranked, isHoliday: noHoliday, reply: REPLY };
  const row = {
    monthDay: "04/17(土)",
    time: "13:00～ 17:00",
    roomText: "亀戸スポーツセンター大体育室 半面（最小：半面）",
    status: "申込中",
  };

  it("いまの申込を載せ、返信すると置き換わることを書く", () => {
    const [first] = formatLotteryMessages({ ...base, currentApplications: [row, { ...row, monthDay: "04/29(木)" }] });
    expect(first).toContain("📌 いまの申込（2 件）");
    expect(first).toContain("・4/17(土) 午後 亀戸");
    expect(first).toContain("・4/29(木) 午後 亀戸");
    expect(first).toContain("返信すると、この内容に置き換えます");
  });

  it("申込がなければ「なし」と書く", () => {
    const [first] = formatLotteryMessages({ ...base, currentApplications: [] });
    expect(first).toContain("📌 いまの申込: なし");
    expect(first).not.toContain("置き換えます");
  });

  it("読めなかったときは、そのことを書く", () => {
    const [first] = formatLotteryMessages({ ...base, currentApplications: null });
    expect(first).toContain("いまの申込を読めませんでした");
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

function stored(listNo: number, over: Partial<StoredCandidate> = {}): StoredCandidate {
  return {
    ...c(),
    id: `c${listNo}`,
    listNo,
    recommended: false,
    applyStatus: "notified",
    applyNote: null,
    ...over,
  };
}

describe("formatReminderMessage", () => {
  it("まだ返信がないこと・おすすめ（一覧の番号）・期限・書き方を書く", () => {
    const text = formatReminderMessage({
      target,
      replyDeadline: "12/31 23:30",
      recommended: [stored(1, { recommended: true }), stored(4, { recommended: true, slotDate: "2027-04-10" })],
      isHoliday: noHoliday,
    });
    expect(text).toContain("まだ返信がありません");
    expect(text).toContain("1. 4/3(土) 午後 深川");
    expect(text).toContain("4. 4/10(土) 午後 深川");
    expect(text).toContain("12/31 23:30");
    expect(text).toContain("NG");
  });
});

describe("formatUnfinishedMessage", () => {
  it("申込が終わっていない候補と、何か返信すれば再開できることを書く", () => {
    const text = formatUnfinishedMessage({
      target,
      candidates: [stored(1, { applyStatus: "applied" }), stored(3, { applyStatus: "approved" })],
      isHoliday: noHoliday,
    });
    expect(text).toContain("申込が終わっていません");
    expect(text).toContain("3. 4/3(土) 午後 深川");
    expect(text).toContain("何か返信すると");
    expect(text).not.toContain("1. ");
  });
});

describe("formatRoundStatusMessage", () => {
  it("承認済みの回は、承認した候補の申込状況を書く（未承認は出さない）", () => {
    const text = formatRoundStatusMessage({
      target,
      status: "approved",
      candidates: [stored(1, { applyStatus: "applied" }), stored(2), stored(3, { applyStatus: "failed" })],
      isHoliday: noHoliday,
    });
    expect(text).toContain("2027年4月分");
    expect(text).toContain("1. 4/3(土) 午後 深川 → 申込済み");
    expect(text).toContain("3. 4/3(土) 午後 深川 → 失敗");
    expect(text).not.toContain("2. ");
  });

  it("申し込まないの回は、その旨を書く", () => {
    const text = formatRoundStatusMessage({ target, status: "declined", candidates: [], isHoliday: noHoliday });
    expect(text).toContain("申し込まない");
  });
});

describe("formatFailureMessage の段階", () => {
  it("DB の段階名を出す", () => {
    expect(formatFailureMessage({ stage: "store", reason: "x", secrets: [] })).toContain("段階: DB");
  });
});

describe("formatApplyResultMessage", () => {
  const base = {
    target,
    isHoliday: noHoliday,
  };

  it("候補ごとの結果と、申込の時点の応募数・枠数を書く", () => {
    const text = formatApplyResultMessage({
      ...base,
      dryRun: false,
      results: [
        { candidate: stored(1), outcome: { kind: "applied" }, counts: { applicants: 5, capacity: 2 } },
        {
          candidate: stored(3, { slotDate: "2027-04-10" }),
          outcome: { kind: "failed", stage: "confirm", reason: "申込の上限を超えています" },
        },
      ],
    });
    expect(text).toContain("2027年4月分");
    expect(text).toContain("1. 4/3(土) 午後 深川 → 申込済み（申込時 応募5・枠2）");
    expect(text).toContain("3. 4/10(土) 午後 深川 → 失敗（申込内容確認と確定）: 申込の上限を超えています");
    expect(text).toContain("抽選申込内容の確認と削除");
    expect(text).not.toContain("dry-run");
  });

  it("申込一覧にもともとあった枠・確かめられない枠・扱わなかった枠を書き分ける", () => {
    const text = formatApplyResultMessage({
      ...base,
      dryRun: false,
      results: [
        { candidate: stored(1), outcome: { kind: "already_applied" } },
        { candidate: stored(2), outcome: { kind: "unverified" } },
        { candidate: stored(3), outcome: { kind: "skipped" } },
      ],
    });
    expect(text).toContain("1. 4/3(土) 午後 深川 → 申込済み（申込一覧にありました）");
    expect(text).toContain("2. 4/3(土) 午後 深川 → 確認できず");
    expect(text).toContain("申込一覧を確かめてください");
    expect(text).toContain("3. 4/3(土) 午後 深川 → 別の実行で処理中");
  });

  it("dry-run は、確定していないことをはっきり書く", () => {
    const text = formatApplyResultMessage({
      ...base,
      dryRun: true,
      results: [{ candidate: stored(1), outcome: { kind: "dry_run" } }],
    });
    expect(text).toContain("dry-run");
    expect(text).toContain("1. 4/3(土) 午後 深川 → 申込内容確認まで進みました（確定していません）");
  });

  it("理由に秘密が入っていても伏せる", () => {
    const text = formatApplyResultMessage({
      ...base,
      dryRun: false,
      secrets: ["SECRET-PW"],
      results: [
        { candidate: stored(1), outcome: { kind: "failed", stage: "select", reason: "fill SECRET-PW" } },
      ],
    });
    expect(text).not.toContain("SECRET-PW");
    expect(text).toContain("***");
  });
});

describe("formatApplyResultMessage: 置き換えの取消", () => {
  const row = {
    monthDay: "04/17(土)",
    time: "13:00～ 17:00",
    roomText: "亀戸スポーツセンター大体育室 半面（最小：半面）",
    status: "申込中",
  };

  it("取り消した申込を、結果ごとに書く", () => {
    const text = formatApplyResultMessage({
      target,
      isHoliday: noHoliday,
      dryRun: false,
      results: [{ candidate: stored(1), outcome: { kind: "applied" } }],
      cancellations: [
        { row, outcome: { kind: "cancelled" } },
        { row: { ...row, monthDay: "04/29(木)" }, outcome: { kind: "cancel_failed", stage: "cancel", reason: "画面が違う" } },
        { row: { ...row, monthDay: "04/24(土)" }, outcome: { kind: "cancel_unverified" } },
      ],
    });
    expect(text).toContain("承認にない申込の取消");
    expect(text).toContain("・4/17(土) 午後 亀戸 → 取消済み");
    expect(text).toContain("・4/29(木) 午後 亀戸 → 取消に失敗（申込の取消）: 画面が違う");
    expect(text).toContain("・4/24(土) 午後 亀戸 → 取消を確認できず");
    expect(text).not.toContain("取り消したのに申し込めなかった");
  });

  it("取り消したのに申し込めなかった枠があれば、はっきり書く", () => {
    const text = formatApplyResultMessage({
      target,
      isHoliday: noHoliday,
      dryRun: false,
      results: [{ candidate: stored(1), outcome: { kind: "failed", stage: "select", reason: "上限" } }],
      cancellations: [{ row, outcome: { kind: "cancelled" } }],
    });
    expect(text).toContain("取り消したのに申し込めなかった枠があります");
  });

  it("dry-run の取消は、取り消していないことを書く", () => {
    const text = formatApplyResultMessage({
      target,
      isHoliday: noHoliday,
      dryRun: true,
      results: [],
      cancellations: [{ row, outcome: { kind: "cancel_dry_run" } }],
    });
    expect(text).toContain("取消の確認画面まで進みました（取り消していません）");
  });

  it("取り消すものがなければ、取消の段落を出さない", () => {
    const text = formatApplyResultMessage({
      target,
      isHoliday: noHoliday,
      dryRun: false,
      results: [{ candidate: stored(1), outcome: { kind: "applied" } }],
      cancellations: [],
    });
    expect(text).not.toContain("承認にない申込の取消");
  });
});

describe("formatApplyFailureMessage", () => {
  it("申込ジョブ全体の失敗を、段階名・理由・入口 URL で書く（秘密は伏せる）", () => {
    const text = formatApplyFailureMessage({ stage: "login", reason: "boom SECRET-PW", secrets: ["SECRET-PW"] });
    expect(text).toContain("抽選の申込");
    expect(text).toContain("段階: ログイン");
    expect(text).not.toContain("SECRET-PW");
    expect(text).toContain("https://yoyaku.koto-sports.net/");
  });
});

describe("formatSiteClosedMessage", () => {
  it("停止時間帯で申し込めなかったことと、6:00 以降に返信すれば申し込むことを書く", () => {
    const text = formatSiteClosedMessage({ target });
    expect(text).toContain("2027年4月分");
    expect(text).toContain("申込はしていません");
    expect(text).toContain("0:00〜6:00");
    expect(text).toContain("6:00 以降に何か返信すると申し込みます");
    expect(text).toContain("末日 24:00");
  });
});

describe("maskCurrentApplications（ログに出すとき）", () => {
  it("「いまの申込」の行だけを伏せ、件数と置き換えの一言・ほかの段落は残す", () => {
    const [first] = formatLotteryMessages({
      target,
      deadline: "12/31 中",
      ranked: [c()],
      recommended: [c()],
      isHoliday: noHoliday,
      reply: REPLY,
      currentApplications: [
        { monthDay: "04/17(土)", time: "13:00～ 17:00", roomText: "亀戸スポーツセンター大体育室 半面", status: "申込中" },
      ],
    });
    const masked = maskCurrentApplications(first!);
    expect(masked).toContain("📌 いまの申込（1 件）");
    expect(masked).not.toContain("4/17(土) 午後 亀戸");
    expect(masked).toContain("・（ログでは伏せています）");
    expect(masked).toContain("返信すると、この内容に置き換えます");
    expect(masked).toContain("1. 4/3(土) 午後 深川");
  });

  it("申込状況の行（→ 申込済み など）も伏せる", () => {
    const text = formatRoundStatusMessage({
      target,
      status: "approved",
      candidates: [stored(1, { applyStatus: "applied" })],
      isHoliday: noHoliday,
    });
    const masked = maskCurrentApplications(text);
    expect(masked).not.toContain("4/3(土)");
    expect(masked).toContain("（ログでは伏せています）");
  });

  it("「いまの申込」がない文面はそのまま", () => {
    expect(maskCurrentApplications("abc\n・x")).toBe("abc\n・x");
  });
});
