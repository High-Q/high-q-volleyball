import { describe, it, expect, vi } from "vitest";
import { runLottery, type LotteryDeps, type LotteryDriver } from "./lottery.js";
import type { LotteryCell } from "../lottery/filter.js";
import type { CrawlFailure } from "../core/failure.js";
import type { LinePushResult } from "../notify/line.js";

// 2026-12-31 20:05 JST（末日）→ 対象 2027 年 4 月
const LAST_DAY = new Date("2026-12-31T11:05:00Z");
const NOT_LAST_DAY = new Date("2026-12-30T11:05:00Z");
const NOT_LAST_DAY_DEADLINE = "12/31";

function cell(overrides: Partial<LotteryCell> = {}): LotteryCell {
  return {
    facilityName: "深川スポーツセンター",
    roomName: "大体育室",
    slotDate: "2027-04-03",
    timeBand: "afternoon",
    capacity: 2,
    applicants: 4,
    ...overrides,
  };
}

function driver(overrides: Partial<LotteryDriver> = {}): LotteryDriver {
  return {
    login: vi.fn(async () => undefined),
    openLottery: vi.fn(async () => undefined),
    currentTargetMonth: vi.fn(async () => ({ year: 2027, month: 4 })),
    readCells: vi.fn(async () => [
      cell(),
      cell({ slotDate: "2027-04-04", timeBand: "morning" }),
    ]),
    ...overrides,
  };
}

function setup(overrides: Partial<LotteryDeps> = {}) {
  const captured: CrawlFailure[] = [];
  const sent: string[][] = [];
  const deps: LotteryDeps = {
    now: LAST_DAY,
    force: false,
    driver: driver(),
    notify: vi.fn(async (texts: readonly string[]): Promise<LinePushResult> => {
      sent.push([...texts]);
      return { ok: true, status: 200 };
    }),
    reporter: { capture: (f) => captured.push(f) },
    isHoliday: () => false,
    secrets: ["SECRET-PW"],
    ...overrides,
  };
  return { deps, captured, sent };
}

describe("runLottery", () => {
  it("末日なら候補を集めて LINE に送る", async () => {
    const { deps, captured, sent } = setup();
    const summary = await runLottery(deps);

    expect(summary).toEqual({ status: "notified", scannedCells: 2, candidates: 2 });
    expect(deps.driver.openLottery).toHaveBeenCalledWith({ year: 2027, month: 4 });
    expect(sent).toHaveLength(1);
    const text = sent[0]!.join("\n");
    expect(text).toContain("2027年4月分");
    expect(text).toContain("締切: 12/31 中");
    expect(text).toContain("1. 4/3(土) 午後 深川");
    expect(captured).toEqual([]);
  });

  it("定期起動で末日でなければ、サイトに触らず何も送らない", async () => {
    const { deps, sent } = setup({ now: NOT_LAST_DAY });
    const summary = await runLottery(deps);

    expect(summary).toEqual({ status: "skipped" });
    expect(deps.driver.login).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  it("手動実行なら末日でなくても動く", async () => {
    const { deps, sent } = setup({ now: NOT_LAST_DAY, force: true });
    const summary = await runLottery(deps);

    expect(summary.status).toBe("notified");
    expect(sent).toHaveLength(1);
  });

  it("手動実行でも、締切は実行日ではなく今月の末日を出す", async () => {
    const { deps, sent } = setup({ now: NOT_LAST_DAY, force: true });
    await runLottery(deps);

    expect(sent[0]![0]).toContain(`締切: ${NOT_LAST_DAY_DEADLINE} 中`);
  });

  it.each([
    ["login", "login", "ログイン"],
    ["openLottery", "navigate", "抽選画面への移動"],
    ["readCells", "parse", "枠の読み取り"],
  ] as const)("%s が失敗したら、段階名つきで LINE と reporter に送る", async (method, stage, label) => {
    const { deps, captured, sent } = setup({
      driver: driver({
        [method]: vi.fn(async () => {
          throw new Error("boom SECRET-PW");
        }),
      }),
    });
    const summary = await runLottery(deps);

    expect(summary).toEqual({ status: "failed", stage });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.join("\n")).toContain(`段階: ${label}`);
    expect(sent[0]!.join("\n")).not.toContain("SECRET-PW");
    expect(captured).toHaveLength(1);
    expect(captured[0]!.context).toMatchObject({ stage });
    expect(captured[0]!.message).not.toContain("SECRET-PW");
  });

  it("枠を 1 件も読めなければ、候補 0 件ではなく読み取りの失敗にする", async () => {
    const { deps, captured, sent } = setup({
      driver: driver({ readCells: vi.fn(async () => []) }),
    });
    const summary = await runLottery(deps);

    expect(summary).toEqual({ status: "failed", stage: "parse" });
    expect(captured[0]!.kind).toBe("parse_empty");
    expect(sent[0]!.join("\n")).toContain("段階: 枠の読み取り");
  });

  it("枠は読めたが条件に合う候補が 0 件なら、その旨を送る（失敗にしない）", async () => {
    const { deps, captured, sent } = setup({
      driver: driver({
        readCells: vi.fn(async () => [cell({ slotDate: "2027-04-05" })]), // 月曜
      }),
    });
    const summary = await runLottery(deps);

    expect(summary).toEqual({ status: "no_candidates", scannedCells: 1 });
    expect(sent[0]!.join("\n")).toContain("条件に合う枠がありませんでした");
    expect(captured).toEqual([]);
  });

  it("画面の対象月が計算と違えば、候補を出さずに失敗として知らせる", async () => {
    const { deps, sent } = setup({
      driver: driver({ currentTargetMonth: vi.fn(async () => ({ year: 2027, month: 3 })) }),
    });
    const summary = await runLottery(deps);

    expect(summary).toEqual({ status: "failed", stage: "target_month" });
    expect(deps.driver.readCells).not.toHaveBeenCalled();
    const text = sent[0]!.join("\n");
    expect(text).toContain("段階: 対象月の確認");
    expect(text).toContain("2027年3月");
    expect(text).toContain("2027年4月");
  });

  it("画面から対象月を読めなくても失敗にする", async () => {
    const { deps } = setup({
      driver: driver({ currentTargetMonth: vi.fn(async () => null) }),
    });
    expect(await runLottery(deps)).toEqual({ status: "failed", stage: "target_month" });
  });

  it("LINE 送信に失敗したら reporter に記録して失敗で返す", async () => {
    const { deps, captured } = setup({
      notify: vi.fn(async () => ({ ok: false as const, status: 401, error: "bad token" })),
    });
    const summary = await runLottery(deps);

    expect(summary).toEqual({ status: "failed", stage: "notify" });
    expect(captured).toHaveLength(1);
    expect(captured[0]!.kind).toBe("http_error");
    expect(captured[0]!.context).toMatchObject({ stage: "notify" });
  });
});
