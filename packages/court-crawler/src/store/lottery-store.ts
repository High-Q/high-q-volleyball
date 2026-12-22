/**
 * 体育館抽選の状態（月ごとの回と、通知した候補の申込状況）の読み書き（#399）。
 * 候補通知・申込のジョブ（GitHub Actions）から `court_lottery_rounds` / `court_lottery_candidates`
 * を service_role で使う。LINE 返信の窓口（Edge Function）も同じテーブルを読み書きする。
 * service_role キーはサーバ側（Actions）でのみ使用し、クライアントには決して出さない。
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { TargetMonth } from "../lottery/format.js";
import type { LotteryCandidate, TimeBand } from "../lottery/types.js";

const ROUNDS = "court_lottery_rounds";
const CANDIDATES = "court_lottery_candidates";

export type LotteryRoundStatus = "pending" | "approved" | "declined";
export type LotteryApplyStatus = "notified" | "approved" | "applying" | "applied" | "failed";

/** 月ごとの回。 */
export interface StoredRound {
  id: string;
  target: TargetMonth;
  status: LotteryRoundStatus;
  replyDeadlineAt: Date;
  listSentAt: Date | null;
  remindedAt: Date | null;
}

/** 通知した候補（番号・おすすめ・申込状況つき）。 */
export interface StoredCandidate extends LotteryCandidate {
  id: string;
  listNo: number;
  recommended: boolean;
  applyStatus: LotteryApplyStatus;
  applyNote: string | null;
}

export interface RoundWithCandidates {
  round: StoredRound;
  /** 番号の順。 */
  candidates: StoredCandidate[];
}

export interface SaveNotifiedListInput {
  target: TargetMonth;
  replyDeadlineAt: Date;
  /** 並べ替え済みの全候補（この順に 1 から番号を振る）。 */
  ranked: readonly LotteryCandidate[];
  /** おすすめ（`ranked` の要素）。 */
  recommended: readonly LotteryCandidate[];
  now: Date;
}

export type SaveNotifiedListResult =
  /** 候補を保存した（回は返信待ち）。 */
  | { status: "saved" }
  /** 回が返信待ちでないので、候補を変えなかった。 */
  | { status: "kept"; current: RoundWithCandidates };

export interface LotteryStore {
  /** 対象月の回と候補。回がなければ null。 */
  getRound(target: TargetMonth): Promise<RoundWithCandidates | null>;
  /**
   * 通知する一覧を保存する。回がなければ作る。回が返信待ちのときだけ候補を入れ替え、
   * 一覧を送った時刻と返信の期限を更新する。返信待ちでなければ何も変えない。
   */
  saveNotifiedList(input: SaveNotifiedListInput): Promise<SaveNotifiedListResult>;
  /** 再通知した時刻を記録する。 */
  markReminded(roundId: string, now: Date): Promise<void>;
  /**
   * 申込の対象。承認済みの回のうち、承認済みか申込中のまま残った候補がある最新の回と、
   * その候補（番号の順）。なければ null。対象月で探さないのは、締切（末日 24:00）の直後に
   * ジョブが動いても「締切後」と知らせられるようにするため（対象月は日付が変わると次の回に移る）。
   */
  listApplyTargets(): Promise<RoundWithCandidates | null>;
  /** 承認済み → 申込中 に変える。まだ承認済みのときだけ変え、変えられたら true。 */
  claim(candidateId: string): Promise<boolean>;
  /** 申込済みにする。 */
  markApplied(candidateId: string, now: Date): Promise<void>;
  /** 失敗にする（理由つき）。 */
  markFailed(candidateId: string, note: string): Promise<void>;
}

/** 対象月を `target_month`（月の 1 日）にする。 */
export function targetMonthDate(t: TargetMonth): string {
  return `${t.year}-${String(t.month).padStart(2, "0")}-01`;
}

interface RoundRow {
  id: string;
  target_month: string;
  status: LotteryRoundStatus;
  reply_deadline_at: string;
  list_sent_at: string | null;
  reminded_at: string | null;
}

interface CandidateRow {
  id: string;
  list_no: number;
  facility_name: string;
  room_name: string;
  slot_date: string;
  time_band: TimeBand;
  capacity: number;
  applicants: number;
  recommended: boolean;
  apply_status: LotteryApplyStatus;
  apply_note: string | null;
}

const ROUND_COLUMNS = "id,target_month,status,reply_deadline_at,list_sent_at,reminded_at";
const CANDIDATE_COLUMNS =
  "id,list_no,facility_name,room_name,slot_date,time_band,capacity,applicants,recommended,apply_status,apply_note";

function fromRoundRow(r: RoundRow): StoredRound {
  return {
    id: r.id,
    target: { year: Number(r.target_month.slice(0, 4)), month: Number(r.target_month.slice(5, 7)) },
    status: r.status,
    replyDeadlineAt: new Date(r.reply_deadline_at),
    listSentAt: r.list_sent_at ? new Date(r.list_sent_at) : null,
    remindedAt: r.reminded_at ? new Date(r.reminded_at) : null,
  };
}

function fromCandidateRow(r: CandidateRow): StoredCandidate {
  return {
    id: r.id,
    listNo: r.list_no,
    facilityName: r.facility_name,
    roomName: r.room_name,
    slotDate: r.slot_date,
    timeBand: r.time_band,
    capacity: r.capacity,
    applicants: r.applicants,
    recommended: r.recommended,
    applyStatus: r.apply_status,
    applyNote: r.apply_note,
  };
}

function fail(op: string, error: { message: string } | null): void {
  if (error) throw new Error(`${op}: ${error.message}`);
}

/** Supabase 実装。テストでは偽物の client を渡す。 */
export function createLotteryStore(client: SupabaseClient): LotteryStore {
  async function readRound(target: TargetMonth): Promise<StoredRound | null> {
    const { data, error } = await client
      .from(ROUNDS)
      .select(ROUND_COLUMNS)
      .eq("target_month", targetMonthDate(target))
      .limit(1);
    fail("回の読み取り", error);
    const row = (data as RoundRow[] | null)?.[0];
    return row ? fromRoundRow(row) : null;
  }

  async function readCandidates(roundId: string): Promise<StoredCandidate[]> {
    const { data, error } = await client
      .from(CANDIDATES)
      .select(CANDIDATE_COLUMNS)
      .eq("round_id", roundId)
      .order("list_no", { ascending: true });
    fail("候補の読み取り", error);
    return ((data as CandidateRow[] | null) ?? []).map(fromCandidateRow);
  }

  return {
    async getRound(target) {
      const round = await readRound(target);
      return round ? { round, candidates: await readCandidates(round.id) } : null;
    },

    async saveNotifiedList(input) {
      // 回がなければ作る（あれば何もしない）。
      const { error: upsertError } = await client.from(ROUNDS).upsert(
        {
          target_month: targetMonthDate(input.target),
          reply_deadline_at: input.replyDeadlineAt.toISOString(),
        },
        { onConflict: "target_month", ignoreDuplicates: true },
      );
      fail("回の作成", upsertError);
      const round = await readRound(input.target);
      if (!round) throw new Error("回の作成: 作ったはずの回が読めません");
      if (round.status !== "pending") {
        return { status: "kept", current: { round, candidates: await readCandidates(round.id) } };
      }

      // 返信待ちの回の候補は全部「未承認」なので入れ替えてよい（承認済みの候補は消さない）。
      // 消してから入れるまでの短い間に返信が来ると、番号が見つからない返事になる（送り直せばよい）。
      const { error: deleteError } = await client
        .from(CANDIDATES)
        .delete()
        .eq("round_id", round.id)
        .eq("apply_status", "notified");
      fail("候補の入れ替え（削除）", deleteError);

      const recommended = new Set(input.recommended);
      if (input.ranked.length > 0) {
        const { error: insertError } = await client.from(CANDIDATES).insert(
          input.ranked.map((c, i) => ({
            round_id: round.id,
            list_no: i + 1,
            facility_name: c.facilityName,
            room_name: c.roomName,
            slot_date: c.slotDate,
            time_band: c.timeBand,
            capacity: c.capacity,
            applicants: c.applicants,
            recommended: recommended.has(c),
          })),
        );
        fail("候補の入れ替え（追加）", insertError);
      }

      const { error: updateError } = await client
        .from(ROUNDS)
        .update({
          list_sent_at: input.now.toISOString(),
          reply_deadline_at: input.replyDeadlineAt.toISOString(),
        })
        .eq("id", round.id)
        .eq("status", "pending");
      fail("一覧を送った時刻の記録", updateError);
      return { status: "saved" };
    },

    async markReminded(roundId, now) {
      const { error } = await client
        .from(ROUNDS)
        .update({ reminded_at: now.toISOString() })
        .eq("id", roundId);
      fail("再通知の記録", error);
    },

    async listApplyTargets() {
      const { data: rounds, error } = await client
        .from(ROUNDS)
        .select(ROUND_COLUMNS)
        .eq("status", "approved")
        .order("target_month", { ascending: false })
        .limit(3);
      fail("申込の対象の回の読み取り", error);
      for (const row of (rounds as RoundRow[] | null) ?? []) {
        const { data, error: candError } = await client
          .from(CANDIDATES)
          .select(CANDIDATE_COLUMNS)
          .eq("round_id", row.id)
          .in("apply_status", ["approved", "applying"])
          .order("list_no", { ascending: true });
        fail("申込の対象の読み取り", candError);
        const candidates = ((data as CandidateRow[] | null) ?? []).map(fromCandidateRow);
        if (candidates.length > 0) return { round: fromRoundRow(row), candidates };
      }
      return null;
    },

    async claim(candidateId) {
      const { data, error } = await client
        .from(CANDIDATES)
        .update({ apply_status: "applying" })
        .eq("id", candidateId)
        .eq("apply_status", "approved")
        .select("id");
      fail("申込中への変更", error);
      return (data?.length ?? 0) > 0;
    },

    async markApplied(candidateId, now) {
      const { error } = await client
        .from(CANDIDATES)
        .update({ apply_status: "applied", applied_at: now.toISOString(), apply_note: null })
        .eq("id", candidateId);
      fail("申込済みの記録", error);
    },

    async markFailed(candidateId, note) {
      const { error } = await client
        .from(CANDIDATES)
        .update({ apply_status: "failed", apply_note: note })
        .eq("id", candidateId);
      fail("失敗の記録", error);
    },
  };
}

/** service_role キーで client を作って {@link createLotteryStore} する。 */
export function createSupabaseLotteryStore(url: string, serviceRoleKey: string): LotteryStore {
  return createLotteryStore(
    createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } }),
  );
}
