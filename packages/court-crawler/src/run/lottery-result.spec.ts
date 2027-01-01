import { describe, it, expect, vi } from "vitest";
import { runLotteryResult, type LotteryResultDeps, type LotteryResultDriver } from "./lottery-result.js";
import type { CrawlFailure } from "../core/failure.js";
import type { LinePushResult } from "../notify/line.js";
import type { SlotView } from "../lottery/types.js";

/** JST の y-m-d hh:mm。 */
function jst(y: number, m: number, d: number, hh = 8, mm = 5): Date {
  return new Date(Date.UTC(y, m - 1, d, hh, mm) - 9 * 60 * 60 * 1000);
}

const JAN_4 = jst(2027, 1, 4); // 1 月の初日 → 対象 2027 年 4 月
const JAN_6 = jst(2027, 1, 6); // 前日
const JAN_2 = jst(2027, 1, 2); // 1 月は何もしない
const FEB_4 = jst(2027, 2, 4); // 1 月以外の 4 日は何もしない

function slot(monthDay: string, status: string, roomText = "深川スポーツセンター大体育室"): SlotView {
  return { monthDay, time: "13:00～17:00", roomText, status };
}

function fakeDriver(rows: SlotView[] | Error = [], overrides: Partial<LotteryResultDriver> = {}) {
  const driver: LotteryResultDriver = {
    login: vi.fn(async () => undefined),
    openResults: vi.fn(async () => undefined),
    readResults: vi.fn(async () => {
      if (rows instanceof Error) throw rows;
      return rows;
    }),
    ...overrides,
  };
  return driver;
}

function setup(over: Partial<LotteryResultDeps> = {}, push: LinePushResult = { ok: true, status: 200 }) {
  const sent: string[][] = [];
  const failures: CrawlFailure[] = [];
  const deps: LotteryResultDeps = {
    now: JAN_4,
    force: false,
    driver: fakeDriver(),
    notify: vi.fn(async (texts: readonly string[]) => {
      sent.push([...texts]);
      return push;
    }),
    reporter: { capture: (f) => failures.push(f) },
    isSiteOpen: () => true,
    // いまの表記の対応表は空（spike 前）なので、テストでは状態を注入する。
    classify: (text) =>
      (({ 当選: "won_pending", 申請済: "won_requested", 落選: "lost" }) as const)[text as "当選"] ?? "unknown",
    secrets: ["user-123", "pass-xyz"],
    ...over,
  };
  return { deps, sent, failures };
}

describe("runLotteryResult: 定期起動の日付", () => {
  it("1 月 2 日は何もしない（サイトにアクセスしない）", async () => {
    const driver = fakeDriver();
    const { deps, sent } = setup({ now: JAN_2, driver });
    expect(await runLotteryResult(deps)).toEqual({ status: "skipped" });
    expect(driver.login).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  it("1 月以外の 4 日は何もしない", async () => {
    const driver = fakeDriver();
    const { deps, sent } = setup({ now: FEB_4, driver });
    expect(await runLotteryResult(deps)).toEqual({ status: "skipped" });
    expect(driver.login).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  it("手動実行は日付に関係なく初日と同じ内容を作る", async () => {
    const { deps, sent } = setup({ now: jst(2027, 1, 20), force: true, driver: fakeDriver([slot("04/17(土)", "落選")]) });
    const summary = await runLotteryResult(deps);
    expect(summary).toMatchObject({ status: "sent", kind: "first" });
    expect(sent[0]?.[0]).toContain("当選はありませんでした");
  });

  it("停止時間帯に始まったら、サイトにアクセスせず、送らず、Sentry にも記録しない", async () => {
    const driver = fakeDriver();
    const { deps, sent, failures } = setup({ now: jst(2027, 1, 4, 1, 0), driver, isSiteOpen: () => false });
    expect(await runLotteryResult(deps)).toEqual({ status: "skipped" });
    expect(driver.login).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
    expect(failures).toEqual([]);
  });
});

describe("runLotteryResult: 初日", () => {
  it("当選・落選と期限を送る（対象月のほかの行は除く）", async () => {
    const { deps, sent } = setup({
      driver: fakeDriver([
        slot("04/17(土)", "当選"),
        slot("04/29(木)", "落選", "亀戸スポーツセンター大体育室"),
        slot("03/20(土)", "当選"),
      ]),
    });
    const summary = await runLotteryResult(deps);
    expect(summary).toEqual({ status: "sent", kind: "first", wonPending: 1, wonRequested: 0, lost: 1, unknown: 0 });
    const text = sent[0]?.[0] ?? "";
    expect(text).toContain("2027年4月分");
    expect(text).toContain("1/7(木) 24:00");
    expect(text).toContain("4/17(土) 午後 深川（まだ申請していません）");
    expect(text).toContain("4/29(木) 午後 亀戸");
    expect(text).not.toContain("3/20");
  });

  it("申込がなければその旨を送る", async () => {
    const { deps, sent } = setup({ driver: fakeDriver([]) });
    expect(await runLotteryResult(deps)).toMatchObject({ status: "sent", kind: "first" });
    expect(sent[0]?.[0]).toContain("この月の抽選の申込はありませんでした");
  });
});

describe("runLotteryResult: 前日", () => {
  it("まだ申請していない当選があれば送る", async () => {
    const { deps, sent } = setup({ now: JAN_6, driver: fakeDriver([slot("04/17(土)", "当選")]) });
    expect(await runLotteryResult(deps)).toMatchObject({ status: "sent", kind: "eve", wonPending: 1 });
    expect(sent[0]?.[0]).toContain("明日 1/7(木) 24:00");
  });

  it("すべて申請済みなら送らない", async () => {
    const { deps, sent } = setup({ now: JAN_6, driver: fakeDriver([slot("04/17(土)", "申請済")]) });
    expect(await runLotteryResult(deps)).toMatchObject({ status: "not_needed", wonRequested: 1 });
    expect(sent).toEqual([]);
  });

  it("落選だけ・申込なしなら送らない", async () => {
    const a = setup({ now: JAN_6, driver: fakeDriver([slot("04/17(土)", "落選")]) });
    expect(await runLotteryResult(a.deps)).toMatchObject({ status: "not_needed" });
    expect(a.sent).toEqual([]);
    const b = setup({ now: JAN_6, driver: fakeDriver([]) });
    expect(await runLotteryResult(b.deps)).toMatchObject({ status: "not_needed" });
    expect(b.sent).toEqual([]);
  });

  it("読み取れない表記の行があれば送る", async () => {
    const { deps, sent } = setup({ now: JAN_6, driver: fakeDriver([slot("04/17(土)", "抽選済")]) });
    expect(await runLotteryResult(deps)).toMatchObject({ status: "sent", kind: "eve", unknown: 1 });
    expect(sent[0]?.[0]).toContain("状態「抽選済」");
  });
});

describe("runLotteryResult: 失敗", () => {
  it("ログインの失敗: 期限と段階を送り、Sentry に記録し、失敗で返す（秘密は伏せる）", async () => {
    const driver = fakeDriver([], {
      login: vi.fn(async () => {
        throw new Error("user-123 でログインできません");
      }),
    });
    const { deps, sent, failures } = setup({ driver });
    expect(await runLotteryResult(deps)).toEqual({ status: "failed", kind: "first", stage: "login" });
    expect(sent[0]?.[0]).toContain("段階: ログイン");
    expect(sent[0]?.[0]).toContain("1/7(木) 24:00");
    expect(sent[0]?.[0]).not.toContain("user-123");
    expect(failures).toHaveLength(1);
    expect(failures[0]?.message).not.toContain("user-123");
    expect(failures[0]?.context).toMatchObject({ stage: "login", feature: "lottery_result" });
  });

  it("表が見つからない: 当選なしではなく、読み取りの失敗として送る", async () => {
    const { deps, sent } = setup({ driver: fakeDriver(new Error("結果の表が見つかりません")) });
    expect(await runLotteryResult(deps)).toEqual({ status: "failed", kind: "first", stage: "parse" });
    expect(sent[0]?.[0]).toContain("段階: 結果の読み取り");
    expect(sent[0]?.[0]).not.toContain("当選はありませんでした");
  });

  it("画面の移動の失敗は navigate", async () => {
    const driver = fakeDriver([], {
      openResults: vi.fn(async () => {
        throw new Error("画面に進めませんでした");
      }),
    });
    const { deps } = setup({ driver });
    expect(await runLotteryResult(deps)).toMatchObject({ status: "failed", stage: "navigate" });
  });

  it("前日の読み取りの失敗も、明日が期限であることを送る", async () => {
    const { deps, sent } = setup({ now: JAN_6, driver: fakeDriver(new Error("結果の表が見つかりません")) });
    expect(await runLotteryResult(deps)).toEqual({ status: "failed", kind: "eve", stage: "parse" });
    expect(sent[0]?.[0]).toContain("明日 1/7(木) 24:00");
  });

  it("LINE 送信の失敗: Sentry に記録し、失敗で返す", async () => {
    const { deps, failures } = setup(
      { driver: fakeDriver([slot("04/17(土)", "当選")]) },
      { ok: false, status: 500, error: "server error" },
    );
    expect(await runLotteryResult(deps)).toEqual({ status: "failed", kind: "first", stage: "notify" });
    expect(failures.map((f) => f.context?.stage)).toEqual(["notify"]);
  });

  it("Sentry に送る理由と集計には、当選した枠の日付・施設が入らない", async () => {
    const { deps, failures } = setup(
      { driver: fakeDriver([slot("04/17(土)", "当選")]) },
      { ok: false, status: 500, error: "server error" },
    );
    const summary = await runLotteryResult(deps);
    const dump = JSON.stringify({ summary, failures });
    expect(dump).not.toContain("04/17");
    expect(dump).not.toContain("4/17");
    expect(dump).not.toContain("深川");
  });
});
