// =============================================================================
// Edge Function: koto-lottery-line-webhook
// =============================================================================
// Issue #399: 江東区スポーツネットの体育館抽選について、LINE で届いた候補（#398）に
//   オーナーが返信して承認したら、抽選の申込ジョブ（GitHub Actions）を起動する。
//
// フロー:
//   1. LINE の webhook（POST）を受ける。JWT 検証はしない（LINE は Supabase の JWT を持たない）
//   2. X-Line-Signature を channel secret で検証する。合わなければ 401（何もしない）
//   3. オーナー本人の 1:1 テキストだけを取り出す（それ以外は返事をせず 200）
//   4. 最後に一覧を送った回と、その候補を読む
//   5. 返信を解釈し、回の状態と期限で判断する（_shared/lottery-reply.ts）
//   6. 承認 / 申し込まないを記録する（条件つき更新。同時に 2 通来ても承認は 1 回）
//   7. 必要なら申込ジョブを workflow_dispatch で起動する。返信の文字列は渡さない
//      （ジョブは DB の「承認済みで未申込」の候補だけを読む）
//   8. LINE の reply API で返事する（無料の枠で数えられない）
//   署名を検証したあとは、失敗しても 200 を返す（LINE の送り直しで二重に処理しないため）。
//
// 置き場所: dev の Supabase だけ（design 決定 1）。prd にはデプロイしない。
// 関連:
//   openspec/changes/koto-lottery-line-approval-apply/specs/court-lottery/spec.md
//   openspec/changes/koto-lottery-line-approval-apply/design.md 決定 1・4・8
// =============================================================================

import { createServiceClient } from "../_shared/supabase.ts";
import { captureException } from "../_shared/sentry.ts";
import { verifyLineSignature } from "../_shared/line-signature.ts";
import { extractOwnerTexts } from "../_shared/line-webhook.ts";
import {
  decideLotteryReply,
  dispatchFailedText,
  parseLotteryReply,
  recordFailedText,
  statusText,
  type LotteryApplyStatus,
  type LotteryCandidateView,
  type LotteryRoundStatus,
  type LotteryRoundView,
  type LotteryTimeBand,
} from "../_shared/lottery-reply.ts";

const FUNCTION_NAME = "koto-lottery-line-webhook";
const LINE_REPLY_ENDPOINT = "https://api.line.me/v2/bot/message/reply";
const APPLY_WORKFLOW_DISPATCH_URL =
  "https://api.github.com/repos/High-Q/high-q-volleyball/actions/workflows/court-lottery-apply-koto.yml/dispatches";

type ServiceClient = ReturnType<typeof createServiceClient>;

interface Env {
  channelSecret: string;
  channelToken: string;
  ownerUserId: string;
  dispatchToken: string;
  dryRun: boolean;
}

function loadEnv(): Env {
  return {
    channelSecret: Deno.env.get("KOTO_LINE_CHANNEL_SECRET") ?? "",
    channelToken: Deno.env.get("KOTO_LINE_CHANNEL_TOKEN") ?? "",
    ownerUserId: Deno.env.get("KOTO_LINE_OWNER_USER_ID") ?? "",
    dispatchToken: Deno.env.get("KOTO_GITHUB_DISPATCH_TOKEN") ?? "",
    dryRun: Deno.env.get("KOTO_LOTTERY_APPLY_DRY_RUN") === "1",
  };
}

interface RoundRow {
  id: string;
  target_month: string;
  status: LotteryRoundStatus;
  reply_deadline_at: string;
}

interface CandidateRow {
  id: string;
  list_no: number;
  facility_name: string;
  room_name: string;
  slot_date: string;
  time_band: LotteryTimeBand;
  recommended: boolean;
  apply_status: LotteryApplyStatus;
}

function toRound(r: RoundRow): LotteryRoundView {
  return {
    id: r.id,
    targetMonth: r.target_month,
    status: r.status,
    replyDeadlineAt: new Date(r.reply_deadline_at),
  };
}

function toCandidate(r: CandidateRow): LotteryCandidateView {
  return {
    id: r.id,
    listNo: r.list_no,
    facilityName: r.facility_name,
    roomName: r.room_name,
    slotDate: r.slot_date,
    timeBand: r.time_band,
    recommended: r.recommended,
    applyStatus: r.apply_status,
  };
}

/** 最後に一覧を送った回と、その候補（番号の順）。 */
async function loadLatestRound(
  db: ServiceClient,
): Promise<{ round: LotteryRoundView | null; candidates: LotteryCandidateView[] }> {
  const { data: rounds, error } = await db
    .from("court_lottery_rounds")
    .select("id,target_month,status,reply_deadline_at")
    .not("list_sent_at", "is", null)
    .order("target_month", { ascending: false })
    .limit(1);
  if (error) throw new Error(`回の読み取りに失敗: ${error.message}`);
  const row = (rounds as RoundRow[] | null)?.[0];
  if (!row) return { round: null, candidates: [] };
  return { round: toRound(row), candidates: await loadCandidates(db, row.id) };
}

async function loadCandidates(db: ServiceClient, roundId: string): Promise<LotteryCandidateView[]> {
  const { data, error } = await db
    .from("court_lottery_candidates")
    .select("id,list_no,facility_name,room_name,slot_date,time_band,recommended,apply_status")
    .eq("round_id", roundId)
    .order("list_no", { ascending: true });
  if (error) throw new Error(`候補の読み取りに失敗: ${error.message}`);
  return ((data as CandidateRow[] | null) ?? []).map(toCandidate);
}

/**
 * 承認を記録する。回は返信待ち / 申し込まないのときだけ承認に変える（条件つき更新）。
 * 変えられなかった（別の返信で先に承認された）ときは false。
 */
async function recordApproval(
  db: ServiceClient,
  roundId: string,
  candidateIds: readonly string[],
): Promise<boolean> {
  const now = new Date().toISOString();
  const { data, error } = await db
    .from("court_lottery_rounds")
    .update({ status: "approved", decided_at: now })
    .eq("id", roundId)
    .in("status", ["pending", "declined"])
    .select("id");
  if (error) throw new Error(`承認の記録に失敗: ${error.message}`);
  if (!data || data.length === 0) return false;
  const { error: candError } = await db
    .from("court_lottery_candidates")
    .update({ apply_status: "approved" })
    .eq("round_id", roundId)
    .in("id", [...candidateIds])
    .eq("apply_status", "notified");
  if (candError) throw new Error(`候補の承認の記録に失敗: ${candError.message}`);
  return true;
}

async function recordDecline(db: ServiceClient, roundId: string): Promise<void> {
  const { error } = await db
    .from("court_lottery_rounds")
    .update({ status: "declined", decided_at: new Date().toISOString() })
    .eq("id", roundId)
    .eq("status", "pending");
  if (error) throw new Error(`「申し込まない」の記録に失敗: ${error.message}`);
}

/** 申込ジョブを起動する。返信の文字列は渡さない（入力は dry-run の指定だけ）。 */
async function dispatchApplyJob(env: Env): Promise<boolean> {
  if (!env.dispatchToken) return false;
  const res = await fetch(APPLY_WORKFLOW_DISPATCH_URL, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${env.dispatchToken}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      ref: "master",
      inputs: { dry_run: env.dryRun ? "true" : "false", reason: "LINE の返信で承認" },
    }),
  });
  if (res.status !== 204) {
    // 本文は出さない（トークンの情報を含みうるため）。状態コードだけを記録する。
    console.error(`[${FUNCTION_NAME}] dispatch failed status=${res.status}`);
    return false;
  }
  return true;
}

async function replyLine(env: Env, replyToken: string, text: string): Promise<void> {
  const res = await fetch(LINE_REPLY_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.channelToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ replyToken, messages: [{ type: "text", text }] }),
  });
  if (!res.ok) throw new Error(`LINE reply 失敗: ${res.status}`);
}

/** 1 通の返信を処理して、返事の文面を返す。 */
async function handleReply(db: ServiceClient, env: Env, text: string): Promise<string> {
  const { round, candidates } = await loadLatestRound(db);
  const decision = decideLotteryReply({
    reply: parseLotteryReply(text),
    round,
    candidates,
    now: new Date(),
    dryRun: env.dryRun,
  });

  switch (decision.action) {
    case "reply":
      return decision.reply;
    case "decline":
      await recordDecline(db, round!.id);
      return decision.reply;
    case "approve": {
      let approved: boolean;
      try {
        approved = await recordApproval(db, round!.id, decision.candidateIds);
      } catch (e) {
        captureException(e, { functionName: `${FUNCTION_NAME}.record` });
        return recordFailedText();
      }
      if (!approved) {
        // 別の返信で先に承認されていた。いまの状況を返す（起動はそちらで済んでいる）。
        return statusText(await loadCandidates(db, round!.id), false);
      }
      return (await dispatchApplyJob(env)) ? decision.reply : dispatchFailedText();
    }
    case "status":
      if (decision.dispatch && !(await dispatchApplyJob(env))) return dispatchFailedText();
      return decision.reply;
  }
}

export async function handleKotoLotteryLineWebhook(req: Request): Promise<Response> {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });

  const env = loadEnv();
  const body = await req.text();
  if (!(await verifyLineSignature(body, req.headers.get("x-line-signature"), env.channelSecret))) {
    return new Response("invalid signature", { status: 401 });
  }

  const texts = extractOwnerTexts(body, env.ownerUserId);
  if (texts.length === 0) return new Response("ok", { status: 200 });

  const db = createServiceClient();
  for (const { text, replyToken } of texts) {
    let reply: string;
    try {
      reply = await handleReply(db, env, text);
    } catch (e) {
      captureException(e, { functionName: `${FUNCTION_NAME}.handle` });
      reply = recordFailedText();
    }
    try {
      await replyLine(env, replyToken, reply);
    } catch (e) {
      captureException(e, { functionName: `${FUNCTION_NAME}.reply` });
    }
  }
  return new Response("ok", { status: 200 });
}

Deno.serve(handleKotoLotteryLineWebhook);
