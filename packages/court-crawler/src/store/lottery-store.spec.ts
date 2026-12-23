import { describe, it, expect } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createLotteryStore, targetMonthDate } from "./lottery-store.js";
import type { LotteryCandidate } from "../lottery/types.js";

/** 1 回のクエリで呼ばれた操作（table と、チェーンのメソッド名・引数）。 */
interface Call {
  table: string;
  ops: [string, unknown[]][];
}

/**
 * Supabase client の偽物。`from(table)` からのチェーンを記録し、await されたら
 * `respond` が返す結果（{ data, error }）を返す。
 */
function fakeClient(respond: (call: Call) => { data?: unknown; error?: { message: string } | null }) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      const builder: Record<string, unknown> = {};
      const chain = new Proxy(builder, {
        get(_t, prop: string) {
          if (prop === "then") {
            const result = { data: null, error: null, ...respond(call) };
            return (resolve: (v: unknown) => void) => resolve(result);
          }
          return (...args: unknown[]) => {
            call.ops.push([prop, args]);
            return chain;
          };
        },
      });
      return chain;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

function has(call: Call, op: string, ...args: unknown[]): boolean {
  return call.ops.some(([o, a]) => o === op && JSON.stringify(a.slice(0, args.length)) === JSON.stringify(args));
}

const TARGET = { year: 2027, month: 4 };
const ROUND_ROW = {
  id: "r1",
  target_month: "2027-04-01",
  status: "pending",
  reply_deadline_at: "2026-12-31T14:30:00Z",
  list_sent_at: null,
  reminded_at: null,
};

function cand(over: Partial<LotteryCandidate> = {}): LotteryCandidate {
  return {
    facilityName: "深川スポーツセンター",
    roomName: "大体育室",
    slotDate: "2027-04-03",
    timeBand: "afternoon",
    capacity: 2,
    applicants: 4,
    ...over,
  };
}

describe("targetMonthDate", () => {
  it("月の 1 日にする", () => {
    expect(targetMonthDate({ year: 2027, month: 4 })).toBe("2027-04-01");
    expect(targetMonthDate({ year: 2027, month: 11 })).toBe("2027-11-01");
  });
});

describe("saveNotifiedList", () => {
  const a = cand();
  const b = cand({ slotDate: "2027-04-10" });
  const input = {
    target: TARGET,
    replyDeadlineAt: new Date("2026-12-31T14:30:00Z"),
    ranked: [a, b],
    recommended: [b],
    now: new Date("2026-12-30T11:05:00Z"),
  };

  it("返信待ちの回なら、未承認の候補を消して番号つきで入れ直し、一覧を送った時刻を記録する", async () => {
    const { client, calls } = fakeClient((c) =>
      c.table === "court_lottery_rounds" && has(c, "select") ? { data: [ROUND_ROW] } : {},
    );
    const res = await createLotteryStore(client).saveNotifiedList(input);

    expect(res).toEqual({ status: "saved" });
    const upsert = calls.find((c) => has(c, "upsert"))!;
    expect(upsert.ops[0]![1][1]).toEqual({ onConflict: "target_month", ignoreDuplicates: true });

    const del = calls.find((c) => has(c, "delete"))!;
    expect(del.table).toBe("court_lottery_candidates");
    expect(has(del, "eq", "round_id", "r1")).toBe(true);
    expect(has(del, "eq", "apply_status", "notified")).toBe(true);

    const insert = calls.find((c) => has(c, "insert"))!;
    const rows = insert.ops[0]![1][0] as Record<string, unknown>[];
    expect(rows.map((r) => [r.list_no, r.slot_date, r.recommended])).toEqual([
      [1, "2027-04-03", false],
      [2, "2027-04-10", true],
    ]);

    const update = calls.find((c) => c.table === "court_lottery_rounds" && has(c, "update"))!;
    expect(has(update, "eq", "status", "pending")).toBe(true);
    expect((update.ops[0]![1][0] as Record<string, unknown>).list_sent_at).toBe("2026-12-30T11:05:00.000Z");
  });

  it("承認済みの回なら、候補を変えずにいまの状態を返す", async () => {
    const { client, calls } = fakeClient((c) => {
      if (c.table === "court_lottery_rounds" && has(c, "select")) {
        return { data: [{ ...ROUND_ROW, status: "approved" }] };
      }
      if (c.table === "court_lottery_candidates" && has(c, "select")) {
        return {
          data: [
            {
              id: "c1",
              list_no: 1,
              facility_name: "深川スポーツセンター",
              room_name: "大体育室",
              slot_date: "2027-04-03",
              time_band: "afternoon",
              capacity: 2,
              applicants: 4,
              recommended: true,
              apply_status: "applied",
              apply_note: null,
            },
          ],
        };
      }
      return {};
    });
    const res = await createLotteryStore(client).saveNotifiedList(input);

    expect(res.status).toBe("kept");
    if (res.status !== "kept") return;
    expect(res.current.round.status).toBe("approved");
    expect(res.current.candidates[0]).toMatchObject({ listNo: 1, applyStatus: "applied" });
    expect(calls.some((c) => has(c, "delete") || has(c, "insert"))).toBe(false);
  });

  it("DB のエラーは段階名つきの例外にする", async () => {
    const { client } = fakeClient((c) => (has(c, "upsert") ? { error: { message: "boom" } } : {}));
    await expect(createLotteryStore(client).saveNotifiedList(input)).rejects.toThrow("回の作成: boom");
  });
});

describe("claim", () => {
  it("承認済みのときだけ申込中に変え、変えられたら true", async () => {
    const { client, calls } = fakeClient(() => ({ data: [{ id: "c1" }] }));
    expect(await createLotteryStore(client).claim("c1")).toBe(true);
    const call = calls[0]!;
    expect(call.ops[0]).toEqual(["update", [{ apply_status: "applying" }]]);
    expect(has(call, "eq", "id", "c1")).toBe(true);
    expect(has(call, "eq", "apply_status", "approved")).toBe(true);
  });

  it("変えられなければ（別のジョブが先に押さえた）false", async () => {
    const { client } = fakeClient(() => ({ data: [] }));
    expect(await createLotteryStore(client).claim("c1")).toBe(false);
  });
});

describe("listApplyTargets", () => {
  const candRow = {
    id: "c2",
    list_no: 2,
    facility_name: "深川スポーツセンター",
    room_name: "大体育室",
    slot_date: "2027-04-03",
    time_band: "afternoon",
    capacity: 2,
    applicants: 4,
    recommended: false,
    apply_status: "approved",
    apply_note: null,
  };

  it("承認済みの回を新しい順に見て、終わっていない候補がある回と、その回の全部の候補を返す", async () => {
    const { client, calls } = fakeClient((c) => {
      if (c.table === "court_lottery_rounds") {
        return { data: [{ ...ROUND_ROW, id: "r2", status: "approved" }, { ...ROUND_ROW, status: "approved" }] };
      }
      return has(c, "eq", "round_id", "r2")
        ? { data: [{ ...candRow, id: "x", apply_status: "applied" }] }
        : { data: [{ ...candRow, id: "c1", list_no: 1, apply_status: "applied" }, candRow] };
    });
    const res = await createLotteryStore(client).listApplyTargets();

    expect(res?.round.id).toBe("r1");
    expect(res?.candidates.map((c) => [c.listNo, c.applyStatus])).toEqual([
      [1, "applied"],
      [2, "approved"],
    ]);
    const rounds = calls.find((c) => c.table === "court_lottery_rounds")!;
    expect(has(rounds, "eq", "status", "approved")).toBe(true);
  });

  it("対象がなければ null", async () => {
    const { client } = fakeClient(() => ({ data: [] }));
    expect(await createLotteryStore(client).listApplyTargets()).toBeNull();
  });
});
