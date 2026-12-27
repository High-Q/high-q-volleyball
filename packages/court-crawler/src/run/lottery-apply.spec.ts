import { describe, it, expect, vi } from "vitest";
import {
  runLotteryApply,
  sameSlot,
  type LotteryApplyDeps,
  type LotteryApplyDriver,
  type SlotView,
} from "./lottery-apply.js";
import type { CrawlFailure } from "../core/failure.js";
import type { LinePushResult } from "../notify/line.js";
import type {
  LotteryApplyStatus,
  LotteryStore,
  RoundWithCandidates,
  StoredCandidate,
  StoredRound,
} from "../store/lottery-store.js";

// 返信の期限 2026-12-31 23:30 JST → 申込の締切 24:00 JST = 2026-12-31T15:00:00Z
const ROUND: StoredRound = {
  id: "r1",
  target: { year: 2027, month: 4 },
  status: "approved",
  replyDeadlineAt: new Date("2026-12-31T14:30:00Z"),
  listSentAt: new Date("2026-12-30T11:06:00Z"),
  remindedAt: null,
};
const BEFORE_DEADLINE = new Date("2026-12-31T11:20:00Z"); // 20:20 JST

function cand(listNo: number, over: Partial<StoredCandidate> = {}): StoredCandidate {
  return {
    id: `c${listNo}`,
    listNo,
    facilityName: "深川スポーツセンター",
    roomName: "大体育室",
    slotDate: "2027-04-03",
    timeBand: "afternoon",
    capacity: 2,
    applicants: 4,
    recommended: true,
    applyStatus: "approved",
    applyNote: null,
    ...over,
  };
}

/** 画面の表記（申込一覧・申込内容確認）にした枠。 */
function view(c: StoredCandidate, half = true): SlotView {
  const [, m, d] = c.slotDate.split("-");
  const start = { morning: "09:00", afternoon: "13:00", night: "18:00" }[c.timeBand];
  return {
    monthDay: `${m}/${d}(土)`,
    time: `${start}～17:00`,
    roomText: `${c.facilityName}${c.roomName}${half ? " 半面（最小：半面）" : ""}`,
  };
}

/** 申込一覧を持つ偽物のサイト。submit すると、いま選んでいる枠が申込一覧に入る。 */
function fakeSite(initialApplied: SlotView[] = [], overrides: Partial<LotteryApplyDriver> = {}) {
  const applied = [...initialApplied];
  let selected: StoredCandidate | null = null;
  let cancelling: SlotView | null = null;
  const driver: LotteryApplyDriver = {
    login: vi.fn(async () => undefined),
    readAppliedSlots: vi.fn(async () => [...applied]),
    prepare: vi.fn(async (c) => {
      selected = c as StoredCandidate;
      return { applicants: 5, capacity: 2 };
    }),
    readConfirmation: vi.fn(async () => (selected ? [view(selected)] : [])),
    submit: vi.fn(async () => {
      if (selected) applied.push(view(selected));
    }),
    prepareCancel: vi.fn(async (row: SlotView) => {
      cancelling = row;
      return [{ ...row, status: "申込中" }];
    }),
    confirmCancel: vi.fn(async () => {
      const i = applied.findIndex((v) => v === cancelling);
      if (i >= 0) applied.splice(i, 1);
    }),
    ...overrides,
  };
  return { driver, applied };
}

/** メモリ上の店。候補の申込状況を書き換える。 */
function memoryStore(candidates: StoredCandidate[], overrides: Partial<LotteryStore> = {}) {
  const status = new Map<string, LotteryApplyStatus>(candidates.map((c) => [c.id, c.applyStatus]));
  const notes = new Map<string, string>();
  const store: LotteryStore = {
    getRound: vi.fn(async () => null),
    saveNotifiedList: vi.fn(async () => ({ status: "saved" as const })),
    markReminded: vi.fn(async () => undefined),
    listApplyTargets: vi.fn(async (): Promise<RoundWithCandidates | null> => {
      const all = candidates.map((c) => ({ ...c, applyStatus: status.get(c.id)! }));
      return all.some((c) => ["approved", "applying"].includes(c.applyStatus))
        ? { round: ROUND, candidates: all }
        : null;
    }),
    claim: vi.fn(async (id: string) => {
      if (status.get(id) !== "approved") return false;
      status.set(id, "applying");
      return true;
    }),
    markApplied: vi.fn(async (id: string) => {
      status.set(id, "applied");
    }),
    markFailed: vi.fn(async (id: string, note: string) => {
      status.set(id, "failed");
      notes.set(id, note);
    }),
    ...overrides,
  };
  return { store, status, notes };
}

function setup(
  candidates: StoredCandidate[],
  opts: { applied?: SlotView[]; driver?: Partial<LotteryApplyDriver>; deps?: Partial<LotteryApplyDeps> } = {},
) {
  const site = fakeSite(opts.applied, opts.driver);
  const mem = memoryStore(candidates);
  const captured: CrawlFailure[] = [];
  const sent: string[][] = [];
  const deps: LotteryApplyDeps = {
    now: () => BEFORE_DEADLINE,
    dryRun: false,
    store: mem.store,
    driver: site.driver,
    notify: vi.fn(async (texts: readonly string[]): Promise<LinePushResult> => {
      sent.push([...texts]);
      return { ok: true, status: 200 };
    }),
    reporter: { capture: (f) => captured.push(f) },
    isHoliday: () => false,
    isSiteOpen: () => true,
    secrets: ["SECRET-PW"],
    ...opts.deps,
  };
  return { deps, ...site, ...mem, captured, sent };
}

describe("sameSlot", () => {
  const c = cand(1);
  it("日付（月/日）・開始時刻の時間帯・施設と室場が合えば同じ枠", () => {
    expect(sameSlot(c, view(c))).toBe(true);
    expect(sameSlot(c, { ...view(c), monthDay: "2027/04/03" })).toBe(true);
  });

  it("日付・時間帯・施設のどれかが違えば別の枠", () => {
    expect(sameSlot(c, { ...view(c), monthDay: "04/10(土)" })).toBe(false);
    expect(sameSlot(c, { ...view(c), time: "09:00～12:00" })).toBe(false);
    expect(sameSlot(c, { ...view(c), roomText: "亀戸スポーツセンター大体育室" })).toBe(false);
  });

  it("requireHalf なら半面であることも確かめる", () => {
    expect(sameSlot(c, view(c, false), { requireHalf: true })).toBe(false);
    expect(sameSlot(c, view(c, true), { requireHalf: true })).toBe(true);
  });
});

describe("runLotteryApply", () => {
  it("承認された候補を半面で申し込み、申込一覧で確かめて申込済みにし、結果を 1 通送る", async () => {
    const a = cand(1);
    const b = cand(3, { slotDate: "2027-04-10" });
    const { deps, driver, status, sent, captured } = setup([a, b]);
    const summary = await runLotteryApply(deps);

    expect(summary).toEqual({ status: "done", dryRun: false, applied: 2, failed: 0, unverified: 0, cancelled: 0 });
    expect(driver.submit).toHaveBeenCalledTimes(2);
    expect(status.get("c1")).toBe("applied");
    expect(status.get("c3")).toBe("applied");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.join("\n")).toContain("1. 4/3(土) 午後 深川 → 申込済み（申込時 応募5・枠2）");
    expect(captured).toEqual([]);
  });

  it("承認された候補がなければ、サイトに触らず何も送らない", async () => {
    const { deps, driver, sent } = setup([cand(1, { applyStatus: "applied" })]);
    expect(await runLotteryApply(deps)).toEqual({ status: "nothing" });
    expect(driver.login).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  it("2 回続けて動いても、確定は候補ごとに 1 回だけ", async () => {
    const ctx = setup([cand(1)]);
    await runLotteryApply(ctx.deps);
    const second = await runLotteryApply(ctx.deps);

    expect(second).toEqual({ status: "nothing" });
    expect(ctx.driver.submit).toHaveBeenCalledTimes(1);
  });

  it("申込中のまま残った候補が申込一覧にあれば、確定せずに申込済みにする", async () => {
    const leftover = cand(1, { applyStatus: "applying" });
    const { deps, driver, status, sent } = setup([leftover], { applied: [view(leftover)] });
    const summary = await runLotteryApply(deps);

    expect(summary).toMatchObject({ status: "done", applied: 1 });
    expect(driver.submit).not.toHaveBeenCalled();
    expect(status.get("c1")).toBe("applied");
    expect(sent[0]!.join("\n")).toContain("申込一覧にありました");
  });

  it("申込一覧に取消済みとして残っている枠は、申込済みと見なさずに申し込む", async () => {
    const a = cand(1);
    const { deps, driver, status } = setup([a], { applied: [{ ...view(a), status: "取消済" }] });
    await runLotteryApply(deps);
    expect(driver.submit).toHaveBeenCalledTimes(1);
    expect(status.get("c1")).toBe("applied");
  });

  it("オーナーが先に手で申し込んでいた枠も、確定せずに申込済みにする", async () => {
    const a = cand(1);
    const { deps, driver, status } = setup([a], { applied: [view(a)] });
    await runLotteryApply(deps);
    expect(driver.submit).not.toHaveBeenCalled();
    expect(status.get("c1")).toBe("applied");
  });

  it("押さえられない（別のジョブが先に押さえた）候補は扱わない", async () => {
    const ctx = setup([cand(1)]);
    ctx.store.claim = vi.fn(async () => false);
    const summary = await runLotteryApply(ctx.deps);

    expect(ctx.driver.prepare).not.toHaveBeenCalled();
    expect(ctx.driver.submit).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ status: "done", applied: 0 });
    expect(ctx.sent[0]!.join("\n")).toContain("別の実行で処理中");
  });

  it("締切後に動いたら、申し込まずに全部を失敗にして知らせる", async () => {
    const { deps, driver, status, sent } = setup([cand(1), cand(3)], {
      deps: { now: () => new Date("2026-12-31T15:00:00Z") },
    });
    const summary = await runLotteryApply(deps);

    expect(driver.login).not.toHaveBeenCalled();
    expect(status.get("c1")).toBe("failed");
    expect(status.get("c3")).toBe("failed");
    expect(summary).toMatchObject({ status: "done", failed: 2 });
    expect(sent[0]!.join("\n")).toContain("締切");
  });

  it("確定の直前に締切を過ぎたら、確定せずに失敗にする", async () => {
    let t = BEFORE_DEADLINE;
    const { deps, driver, status } = setup([cand(1)], {
      deps: { now: () => t },
      driver: {
        readConfirmation: vi.fn(async () => {
          t = new Date("2026-12-31T15:00:01Z");
          return [view(cand(1))];
        }),
      },
    });
    await runLotteryApply(deps);
    expect(driver.submit).not.toHaveBeenCalled();
    expect(status.get("c1")).toBe("failed");
  });

  it("2 件目だけサイトに断られたら、1 件目は申込済み・2 件目は失敗（理由は LINE にだけ）", async () => {
    const a = cand(1);
    const b = cand(3, { slotDate: "2027-04-10" });
    let n = 0;
    const ctx = setup([a, b], {
      driver: {
        prepare: vi.fn(async () => {
          n++;
          if (n === 2) throw new Error("4/10 は申込の上限を超えています");
          return null;
        }),
      },
    });
    // 1 件目の確認画面と申込一覧のため、prepare の代わりに選んだ枠を覚えさせる
    let selected: StoredCandidate = a;
    ctx.driver.readConfirmation = vi.fn(async () => [view(selected)]);
    ctx.driver.submit = vi.fn(async () => {
      ctx.applied.push(view(selected));
      selected = b;
    });
    const summary = await runLotteryApply(ctx.deps);

    expect(summary).toEqual({ status: "done", dryRun: false, applied: 1, failed: 1, unverified: 0, cancelled: 0 });
    expect(ctx.status.get("c1")).toBe("applied");
    expect(ctx.status.get("c3")).toBe("failed");
    expect(ctx.sent[0]!.join("\n")).toContain("申込の上限を超えています");
    expect(ctx.captured).toHaveLength(1);
    expect(ctx.captured[0]!.context).toMatchObject({ stage: "select", feature: "lottery_apply" });
    // Sentry には枠の中身（日付・施設）を入れない
    expect(ctx.captured[0]!.message).not.toContain("4/10");
    expect(ctx.captured[0]!.message).not.toContain("深川");
  });

  it("確認画面の内容が選んだ枠と違えば、確定せずに失敗にする", async () => {
    const { deps, driver, status } = setup([cand(1)], {
      driver: { readConfirmation: vi.fn(async () => [view(cand(9, { slotDate: "2027-04-17" }))]) },
    });
    await runLotteryApply(deps);
    expect(driver.submit).not.toHaveBeenCalled();
    expect(status.get("c1")).toBe("failed");
  });

  it("確定したのに申込一覧に出なければ、申込中のまま残して「申込一覧を確かめて」と送る", async () => {
    const { deps, status, sent } = setup([cand(1)], {
      driver: { submit: vi.fn(async () => undefined) },
    });
    const summary = await runLotteryApply(deps);

    expect(summary).toMatchObject({ status: "done", unverified: 1 });
    expect(status.get("c1")).toBe("applying");
    expect(sent[0]!.join("\n")).toContain("申込一覧を確かめてください");
  });

  it("dry-run は確認画面まで進んで止め、確定せず、DB も変えない", async () => {
    const { deps, driver, store, status, sent } = setup([cand(1), cand(3)], { deps: { dryRun: true } });
    const summary = await runLotteryApply(deps);

    expect(summary).toEqual({ status: "done", dryRun: true, applied: 0, failed: 0, unverified: 0, cancelled: 0 });
    expect(driver.prepare).toHaveBeenCalledTimes(2);
    expect(driver.submit).not.toHaveBeenCalled();
    expect(store.claim).not.toHaveBeenCalled();
    expect(store.markApplied).not.toHaveBeenCalled();
    expect(store.markFailed).not.toHaveBeenCalled();
    expect(status.get("c1")).toBe("approved");
    expect(sent[0]!.join("\n")).toContain("dry-run");
  });

  it("ログインに失敗したら、候補は承認済みのまま残し、段階名つきで知らせる", async () => {
    const { deps, status, sent, captured } = setup([cand(1)], {
      driver: {
        login: vi.fn(async () => {
          throw new Error("boom SECRET-PW");
        }),
      },
    });
    const summary = await runLotteryApply(deps);

    expect(summary).toEqual({ status: "failed", stage: "login" });
    expect(status.get("c1")).toBe("approved");
    const text = sent[0]!.join("\n");
    expect(text).toContain("段階: ログイン");
    expect(text).not.toContain("SECRET-PW");
    expect(captured[0]!.context).toMatchObject({ stage: "login" });
  });

  it("申込の対象を読めなければ、DB の段階の失敗にする", async () => {
    const ctx = setup([cand(1)]);
    ctx.store.listApplyTargets = vi.fn(async () => {
      throw new Error("db down");
    });
    expect(await runLotteryApply(ctx.deps)).toEqual({ status: "failed", stage: "store" });
    expect(ctx.driver.login).not.toHaveBeenCalled();
  });

  it("LINE 送信に失敗したら reporter に記録し、失敗で返す（申込の結果は DB に残っている）", async () => {
    const { deps, status, captured } = setup([cand(1)], {
      deps: { notify: vi.fn(async () => ({ ok: false as const, status: 500, error: "x" })) },
    });
    const summary = await runLotteryApply(deps);

    expect(summary).toEqual({ status: "failed", stage: "notify" });
    expect(status.get("c1")).toBe("applied");
    expect(captured.at(-1)!.context).toMatchObject({ stage: "notify" });
  });
});

describe("runLotteryApply: サイトの停止時間帯", () => {
  const NIGHT = new Date("2026-12-30T16:00:00Z"); // 末日 1:00 JST（締切前）

  it("申込対象があれば、サイトにも DB にも触らず、停止時間帯で申し込めなかったことを LINE で知らせる", async () => {
    const isSiteOpen = vi.fn(() => false);
    const { deps, driver, store, status, sent, captured } = setup([cand(1), cand(3)], {
      deps: { now: () => NIGHT, isSiteOpen },
    });
    const summary = await runLotteryApply(deps);

    expect(summary).toEqual({ status: "site_closed" });
    expect(isSiteOpen).toHaveBeenCalledWith(NIGHT);
    expect(driver.login).not.toHaveBeenCalled();
    expect(store.claim).not.toHaveBeenCalled();
    expect(store.markFailed).not.toHaveBeenCalled();
    expect(status.get("c1")).toBe("approved");
    expect(status.get("c3")).toBe("approved");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.join("\n")).toContain("6:00 以降に何か返信すると申し込みます");
    expect(captured).toEqual([]);
  });

  it("dry-run でも同じく知らせて終える", async () => {
    const { deps, driver, sent } = setup([cand(1)], {
      deps: { now: () => NIGHT, isSiteOpen: () => false, dryRun: true },
    });
    expect(await runLotteryApply(deps)).toEqual({ status: "site_closed" });
    expect(driver.login).not.toHaveBeenCalled();
    expect(sent[0]!.join("\n")).toContain("申込はしていません");
  });

  it("申込対象がなければ、何も送らない", async () => {
    const { deps, sent } = setup([cand(1, { applyStatus: "applied" })], {
      deps: { now: () => NIGHT, isSiteOpen: () => false },
    });
    expect(await runLotteryApply(deps)).toEqual({ status: "nothing" });
    expect(sent).toEqual([]);
  });

  it("締切後なら、停止時間帯より締切の扱いを優先する", async () => {
    const { deps, status, sent } = setup([cand(1)], {
      deps: { now: () => new Date("2026-12-31T16:00:00Z"), isSiteOpen: () => false },
    });
    const summary = await runLotteryApply(deps);

    expect(summary).toMatchObject({ status: "done", failed: 1 });
    expect(status.get("c1")).toBe("failed");
    expect(sent[0]!.join("\n")).toContain("締切");
  });

  it("LINE の送信に失敗したら、送信の失敗として記録する", async () => {
    const { deps, captured } = setup([cand(1)], {
      deps: {
        now: () => NIGHT,
        isSiteOpen: () => false,
        notify: vi.fn(async (): Promise<LinePushResult> => ({ ok: false, status: 500, error: "boom" })),
      },
    });
    expect(await runLotteryApply(deps)).toEqual({ status: "failed", stage: "notify" });
    expect(captured).toHaveLength(1);
  });
});

describe("runLotteryApply: すでにある申込の置き換え", () => {
  /** オーナーが手で入れた申込（承認にない枠）。 */
  const manualA = view(cand(8, { slotDate: "2027-04-17", facilityName: "亀戸スポーツセンター" }));
  const manualB = view(cand(9, { slotDate: "2027-04-29", facilityName: "有明スポーツセンター" }));

  it("承認にない申込を先に取り消してから、承認した枠を申し込む", async () => {
    const x = cand(1);
    const y = cand(3, { slotDate: "2027-04-10" });
    const order: string[] = [];
    const ctx = setup([x, y], { applied: [manualA, manualB] });
    const cancel = ctx.driver.confirmCancel;
    ctx.driver.confirmCancel = vi.fn(async () => {
      order.push("cancel");
      await cancel();
    });
    const submit = ctx.driver.submit;
    ctx.driver.submit = vi.fn(async () => {
      order.push("submit");
      await submit();
    });
    const summary = await runLotteryApply(ctx.deps);

    expect(order).toEqual(["cancel", "cancel", "submit", "submit"]);
    expect(summary).toEqual({ status: "done", dryRun: false, applied: 2, failed: 0, unverified: 0, cancelled: 2 });
    expect(ctx.applied).toHaveLength(2);
    expect(ctx.applied.every((v) => [x, y].some((c) => sameSlot(c, v)))).toBe(true);
  });

  it("承認した枠と同じ申込は残す（取り消さない）", async () => {
    const a = cand(1);
    const x = cand(3, { slotDate: "2027-04-10" });
    const ctx = setup([a, x], { applied: [view(a), manualB] });
    await runLotteryApply(ctx.deps);

    expect(ctx.driver.prepareCancel).toHaveBeenCalledTimes(1);
    expect(ctx.driver.prepareCancel).toHaveBeenCalledWith(manualB);
    expect(ctx.driver.submit).toHaveBeenCalledTimes(1);
    expect(ctx.status.get("c1")).toBe("applied");
    expect(ctx.status.get("c3")).toBe("applied");
  });

  it("前のジョブで申込済みになった承認の枠は、承認の範囲に入れて取り消さない", async () => {
    const done = cand(1, { applyStatus: "applied" });
    const leftover = cand(3, { slotDate: "2027-04-10", applyStatus: "applying" });
    const ctx = setup([done, leftover], { applied: [view(done)] });
    await runLotteryApply(ctx.deps);

    expect(ctx.driver.prepareCancel).not.toHaveBeenCalled();
    expect(ctx.status.get("c3")).toBe("applied");
  });

  it("承認した候補がすべて申込済みなら、取消も申込もしない", async () => {
    const ctx = setup([cand(1, { applyStatus: "applied" })], { applied: [manualA] });
    expect(await runLotteryApply(ctx.deps)).toEqual({ status: "nothing" });
    expect(ctx.driver.prepareCancel).not.toHaveBeenCalled();
  });

  it("対象月以外の申込と、取消済みの行には触らない", async () => {
    const otherMonth = { ...manualA, monthDay: "05/01(土)" };
    const cancelledRow = { ...manualB, status: "取消済" };
    const ctx = setup([cand(1)], { applied: [otherMonth, cancelledRow] });
    await runLotteryApply(ctx.deps);
    expect(ctx.driver.prepareCancel).not.toHaveBeenCalled();
  });

  it("取消の確認画面に出た申込が違えば、取り消さずに失敗にする（申込は続ける）", async () => {
    const ctx = setup([cand(1)], {
      applied: [manualA],
      driver: { prepareCancel: vi.fn(async () => [manualB]) },
    });
    const summary = await runLotteryApply(ctx.deps);

    expect(ctx.driver.confirmCancel).not.toHaveBeenCalled();
    expect(ctx.driver.submit).toHaveBeenCalledTimes(1);
    expect(summary).toMatchObject({ cancelled: 0, applied: 1 });
    expect(ctx.sent[0]!.join("\n")).toContain("取消");
  });

  it("取り消したのに申し込めなかったら、そのことを結果に書く", async () => {
    const ctx = setup([cand(1)], {
      applied: [manualA],
      driver: {
        prepare: vi.fn(async () => {
          throw new Error("申込の上限を超えています");
        }),
      },
    });
    const summary = await runLotteryApply(ctx.deps);

    expect(summary).toMatchObject({ cancelled: 1, failed: 1 });
    expect(ctx.sent[0]!.join("\n")).toContain("取り消したのに申し込めなかった");
  });

  it("確定したのに申込一覧から消えなければ、確認できずとして知らせる", async () => {
    const ctx = setup([cand(1)], {
      applied: [manualA],
      driver: { confirmCancel: vi.fn(async () => undefined) },
    });
    const summary = await runLotteryApply(ctx.deps);
    expect(summary).toMatchObject({ cancelled: 0 });
    expect(ctx.sent[0]!.join("\n")).toContain("取消を確認できず");
  });

  it("dry-run は取消の確認画面まで進んで止め、取り消さない", async () => {
    const ctx = setup([cand(1)], { applied: [manualA], deps: { dryRun: true } });
    await runLotteryApply(ctx.deps);

    expect(ctx.driver.prepareCancel).toHaveBeenCalledTimes(1);
    expect(ctx.driver.confirmCancel).not.toHaveBeenCalled();
    expect(ctx.applied).toEqual([manualA]);
    expect(ctx.sent[0]!.join("\n")).toContain("取り消していません");
  });

  it("失敗の理由は 1 行目だけを LINE に出す（Playwright の呼び出しログは省く）", async () => {
    const ctx = setup([cand(1)], {
      applied: [manualA],
      driver: {
        prepareCancel: vi.fn(async () => {
          throw new Error("locator.click: Timeout 30000ms exceeded.\nCall log:\n  - waiting for getByRole('link')");
        }),
      },
    });
    await runLotteryApply(ctx.deps);
    const text = ctx.sent[0]!.join("\n");
    expect(text).toContain("locator.click: Timeout 30000ms exceeded.");
    expect(text).not.toContain("Call log");
  });

  it("Sentry には取り消した枠の中身を入れない", async () => {
    const ctx = setup([cand(1)], {
      applied: [manualA],
      driver: {
        prepareCancel: vi.fn(async () => {
          throw new Error("4/17 亀戸 の取消に失敗");
        }),
      },
    });
    await runLotteryApply(ctx.deps);
    const cancelReport = ctx.captured.find((f) => f.context?.stage === "cancel")!;
    expect(cancelReport.message).not.toContain("4/17");
    expect(cancelReport.message).not.toContain("亀戸");
  });
});
