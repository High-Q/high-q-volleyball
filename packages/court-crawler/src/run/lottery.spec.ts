import { describe, it, expect, vi } from "vitest";
import { runLottery, type LotteryDeps, type LotteryDriver } from "./lottery.js";
import type { LotteryCell } from "../lottery/filter.js";
import type { CrawlFailure } from "../core/failure.js";
import type { LinePushResult } from "../notify/line.js";
import type {
  LotteryStore,
  RoundWithCandidates,
  SaveNotifiedListInput,
  StoredCandidate,
  StoredRound,
} from "../store/lottery-store.js";

// 2026-12-31 20:05 JST（末日）→ 対象 2027 年 4 月
const LAST_DAY = new Date("2026-12-31T11:05:00Z");
// 2026-12-30 20:05 JST（末日の前日）
const EVE = new Date("2026-12-30T11:05:00Z");
// 2026-12-29 20:05 JST（前日でも末日でもない）
const NOT_LAST_DAY = new Date("2026-12-29T11:05:00Z");
const NOT_LAST_DAY_DEADLINE = "12/31";
// 2026-12-31 22:35 JST（再通知の時刻）
const REMIND_TIME = new Date("2026-12-31T13:35:00Z");

function storedRound(over: Partial<StoredRound> = {}): StoredRound {
  return {
    id: "r1",
    target: { year: 2027, month: 4 },
    status: "pending",
    replyDeadlineAt: new Date("2026-12-31T14:30:00Z"),
    listSentAt: new Date("2026-12-30T11:06:00Z"),
    remindedAt: null,
    ...over,
  };
}

function stored(listNo: number, over: Partial<StoredCandidate> = {}): StoredCandidate {
  return {
    ...cell(),
    timeBand: "afternoon",
    id: `c${listNo}`,
    listNo,
    recommended: false,
    applyStatus: "notified",
    applyNote: null,
    ...over,
  };
}

/** メモリ上の偽物の店。`current` が DB にある回。 */
function memoryStore(current: RoundWithCandidates | null = null, overrides: Partial<LotteryStore> = {}) {
  const saved: SaveNotifiedListInput[] = [];
  const reminded: string[] = [];
  const store: LotteryStore = {
    getRound: vi.fn(async () => current),
    saveNotifiedList: vi.fn(async (input: SaveNotifiedListInput) => {
      if (current && current.round.status !== "pending") return { status: "kept" as const, current };
      saved.push(input);
      return { status: "saved" as const };
    }),
    markReminded: vi.fn(async (roundId: string) => {
      reminded.push(roundId);
    }),
    listApplyTargets: vi.fn(async () => null),
    claim: vi.fn(async () => true),
    markApplied: vi.fn(async () => undefined),
    markFailed: vi.fn(async () => undefined),
    ...overrides,
  };
  return { store, saved, reminded };
}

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
    readAppliedSlots: vi.fn(async () => []),
    ...overrides,
  };
}

function setup(overrides: Partial<LotteryDeps> = {}) {
  const captured: CrawlFailure[] = [];
  const sent: string[][] = [];
  const deps: LotteryDeps = {
    now: LAST_DAY,
    force: false,
    mode: "notify",
    store: memoryStore().store,
    driver: driver(),
    notify: vi.fn(async (texts: readonly string[]): Promise<LinePushResult> => {
      sent.push([...texts]);
      return { ok: true, status: 200 };
    }),
    reporter: { capture: (f) => captured.push(f) },
    isHoliday: () => false,
    isSiteOpen: () => true,
    secrets: ["SECRET-PW"],
    ...overrides,
  };
  return { deps, captured, sent };
}

describe("runLottery", () => {
  it("末日なら候補を集めて LINE に送る", async () => {
    const { deps, captured, sent } = setup();
    const summary = await runLottery(deps);

    expect(summary).toEqual({ status: "notified", scannedCells: 2, candidates: 2, stored: true });
    expect(deps.driver.openLottery).toHaveBeenCalledWith({ year: 2027, month: 4 });
    expect(sent).toHaveLength(1);
    const text = sent[0]!.join("\n");
    expect(text).toContain("2027年4月分");
    expect(text).toContain("締切: 12/31 中");
    expect(text).toContain("1. 4/3(土) 午後 深川");
    expect(captured).toEqual([]);
  });

  it("定期起動で前日でも末日でもなければ、サイトに触らず何も送らない", async () => {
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

  it("前日の夜も候補を集めて送り、保存した一覧に返信の書き方と期限を添える", async () => {
    const { store, saved } = memoryStore();
    const { deps, sent } = setup({ now: EVE, store });
    const summary = await runLottery(deps);

    expect(summary).toMatchObject({ status: "notified", stored: true });
    expect(saved).toHaveLength(1);
    expect(saved[0]!.target).toEqual({ year: 2027, month: 4 });
    expect(saved[0]!.replyDeadlineAt.toISOString()).toBe("2026-12-31T14:30:00.000Z");
    expect(saved[0]!.ranked).toHaveLength(2);
    const text = sent[0]!.join("\n");
    expect(text).toContain("返信の期限: 12/31 23:30");
    expect(text).not.toContain("番号はこの一覧のもの");
  });

  it("末日で回が返信待ちなら、最新の倍率で送り直し、番号が新しいことを書く", async () => {
    const { store, saved } = memoryStore({ round: storedRound(), candidates: [stored(1)] });
    const { deps, sent } = setup({ store });
    await runLottery(deps);

    expect(saved).toHaveLength(1);
    expect(sent[0]!.join("\n")).toContain("番号はこの一覧のもの");
  });

  it.each(["approved", "declined"] as const)(
    "末日で回が %s なら、サイトに触らず何も送らない",
    async (status) => {
      const { store } = memoryStore({ round: storedRound({ status }), candidates: [] });
      const { deps, sent } = setup({ store });
      const summary = await runLottery(deps);

      expect(summary).toEqual({ status: "skipped" });
      expect(deps.driver.login).not.toHaveBeenCalled();
      expect(sent).toEqual([]);
    },
  );

  it("手動実行で回が承認済みなら、サイトに触らず、候補を変えずに申込状況を送る", async () => {
    const { store, saved } = memoryStore({
      round: storedRound({ status: "approved" }),
      candidates: [stored(1, { applyStatus: "applied" }), stored(2)],
    });
    const { deps, sent } = setup({ now: NOT_LAST_DAY, force: true, store });
    const summary = await runLottery(deps);

    expect(summary).toEqual({ status: "status_sent" });
    expect(deps.driver.login).not.toHaveBeenCalled();
    expect(saved).toEqual([]);
    expect(sent[0]!.join("\n")).toContain("1. 4/3(土) 午後 深川 → 申込済み");
  });

  it("候補の保存に失敗しても一覧は送り、返信での申込が使えないことを書いて reporter に記録する", async () => {
    const { store } = memoryStore(null, {
      saveNotifiedList: vi.fn(async () => {
        throw new Error("db down SECRET-PW");
      }),
    });
    const { deps, sent, captured } = setup({ now: EVE, store });
    const summary = await runLottery(deps);

    expect(summary).toMatchObject({ status: "notified", stored: false });
    expect(sent[0]!.join("\n")).toContain("返信での申込が使えません");
    expect(captured).toHaveLength(1);
    expect(captured[0]!.context).toMatchObject({ stage: "store" });
    expect(captured[0]!.message).not.toContain("SECRET-PW");
  });

  it("回の読み取りに失敗しても、一覧の通知は止めない（返信での申込は使えない扱い）", async () => {
    const { store } = memoryStore(null, {
      getRound: vi.fn(async () => {
        throw new Error("db down");
      }),
      saveNotifiedList: vi.fn(async () => {
        throw new Error("db down");
      }),
    });
    const { deps, sent } = setup({ now: EVE, store });
    const summary = await runLottery(deps);

    expect(summary).toMatchObject({ status: "notified", stored: false });
    expect(sent[0]!.join("\n")).toContain("返信での申込が使えません");
  });
});

describe("runLottery: サイトの停止時間帯", () => {
  it("停止時間帯に始まった候補通知は、サイトにも DB にも触らず、何も送らずに終える", async () => {
    const mem = memoryStore();
    const { deps, captured, sent } = setup({ store: mem.store, isSiteOpen: () => false });
    const summary = await runLottery(deps);

    expect(summary).toEqual({ status: "skipped" });
    expect(deps.driver.login).not.toHaveBeenCalled();
    expect(mem.store.getRound).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
    expect(captured).toEqual([]);
  });

  it("手動実行でも、停止時間帯ならサイトに触らない", async () => {
    const { deps, sent } = setup({ force: true, isSiteOpen: () => false });
    const summary = await runLottery(deps);

    expect(summary).toEqual({ status: "skipped" });
    expect(deps.driver.login).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  it("判定には実行時刻を渡す", async () => {
    const isSiteOpen = vi.fn(() => true);
    const { deps } = setup({ isSiteOpen });
    await runLottery(deps);

    expect(isSiteOpen).toHaveBeenCalledWith(LAST_DAY);
  });
});

describe("runLottery: いまの申込", () => {
  it("対象月の有効な申込だけを「いまの申込」として載せる", async () => {
    const { deps, sent } = setup({
      now: EVE,
      driver: driver({
        readAppliedSlots: vi.fn(async () => [
          { monthDay: "04/17(土)", time: "13:00～ 17:00", roomText: "亀戸スポーツセンター大体育室 半面", status: "申込中" },
          { monthDay: "05/01(土)", time: "13:00～ 17:00", roomText: "亀戸スポーツセンター大体育室 半面", status: "申込中" },
          { monthDay: "04/24(土)", time: "13:00～ 17:00", roomText: "有明スポーツセンター大体育室 半面", status: "取消済" },
        ]),
      }),
    });
    await runLottery(deps);
    const text = sent[0]!.join("\n");
    expect(text).toContain("📌 いまの申込（1 件）");
    expect(text).toContain("・4/17(土) 午後 亀戸");
    expect(text).not.toContain("5/1(土)");
  });

  it("申込一覧を読めなくても一覧は送り、読めなかったことを書く（失敗にしない）", async () => {
    const { deps, sent, captured } = setup({
      now: EVE,
      driver: driver({
        readAppliedSlots: vi.fn(async () => {
          throw new Error("menu");
        }),
      }),
    });
    const summary = await runLottery(deps);
    expect(summary).toMatchObject({ status: "notified" });
    expect(sent[0]!.join("\n")).toContain("いまの申込を読めませんでした");
    expect(captured).toEqual([]);
  });
});

describe("runLottery: 再通知（remind）", () => {
  function remindSetup(current: RoundWithCandidates | null, overrides: Partial<LotteryDeps> = {}) {
    const mem = memoryStore(current);
    const ctx = setup({ now: REMIND_TIME, mode: "remind", store: mem.store, ...overrides });
    return { ...ctx, ...mem };
  }

  it("返信待ちの回なら、おすすめと期限を再通知し、再通知済みにする（サイトに触らない）", async () => {
    const { deps, sent, reminded } = remindSetup({
      round: storedRound(),
      candidates: [stored(1, { recommended: true }), stored(2), stored(3, { recommended: true })],
    });
    const summary = await runLottery(deps);

    expect(summary).toEqual({ status: "reminded" });
    expect(deps.driver.login).not.toHaveBeenCalled();
    const text = sent[0]!.join("\n");
    expect(text).toContain("まだ返信がありません");
    expect(text).toContain("1. 4/3(土) 午後 深川");
    expect(text).toContain("3. 4/3(土) 午後 深川");
    expect(reminded).toEqual(["r1"]);
  });

  it("停止時間帯でも、サイトに触らない再通知は今まで通り送る", async () => {
    const { deps, sent } = remindSetup(
      { round: storedRound(), candidates: [stored(1, { recommended: true })] },
      { isSiteOpen: () => false },
    );
    const summary = await runLottery(deps);

    expect(summary).toEqual({ status: "reminded" });
    expect(sent).toHaveLength(1);
  });

  it("もう再通知していれば送らない", async () => {
    const { deps, sent } = remindSetup({
      round: storedRound({ remindedAt: new Date("2026-12-31T13:36:00Z") }),
      candidates: [stored(1, { recommended: true })],
    });
    expect(await runLottery(deps)).toEqual({ status: "skipped" });
    expect(sent).toEqual([]);
  });

  it("承認済みで申込が終わっていない候補があれば、そのことを送る", async () => {
    const { deps, sent } = remindSetup({
      round: storedRound({ status: "approved" }),
      candidates: [stored(1, { applyStatus: "applied" }), stored(2, { applyStatus: "approved" })],
    });
    expect(await runLottery(deps)).toEqual({ status: "unfinished_sent" });
    expect(sent[0]!.join("\n")).toContain("申込が終わっていません");
  });

  it.each([
    ["申し込まない", { round: storedRound({ status: "declined" as const }), candidates: [] }],
    ["承認済みで全部終わっている", { round: storedRound({ status: "approved" as const }), candidates: [stored(1, { applyStatus: "applied" as const })] }],
    ["一覧を送っていない", { round: storedRound({ listSentAt: null }), candidates: [] }],
  ])("%s なら何も送らない", async (_label, current) => {
    const { deps, sent } = remindSetup(current);
    expect(await runLottery(deps)).toEqual({ status: "skipped" });
    expect(sent).toEqual([]);
  });

  it("回がなければ何も送らない", async () => {
    const { deps, sent } = remindSetup(null);
    expect(await runLottery(deps)).toEqual({ status: "skipped" });
    expect(sent).toEqual([]);
  });

  it("末日でなければ（定期起動）何もしない", async () => {
    const { deps, sent } = remindSetup({ round: storedRound(), candidates: [stored(1, { recommended: true })] }, {
      now: new Date("2026-12-30T13:35:00Z"),
    });
    expect(await runLottery(deps)).toEqual({ status: "skipped" });
    expect(sent).toEqual([]);
  });

  it("回の読み取りに失敗したら、DB の段階の失敗として知らせる", async () => {
    const { store } = memoryStore(null, {
      getRound: vi.fn(async () => {
        throw new Error("db down");
      }),
    });
    const { deps, sent, captured } = setup({ now: REMIND_TIME, mode: "remind", store });
    expect(await runLottery(deps)).toEqual({ status: "failed", stage: "store" });
    expect(sent[0]!.join("\n")).toContain("段階: DB");
    expect(captured[0]!.context).toMatchObject({ stage: "store" });
  });
});
