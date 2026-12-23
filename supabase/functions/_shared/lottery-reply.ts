// 体育館抽選の LINE 返信の解釈・判断・返事の文面（Issue #399）
//
// DB や通信を持たない関数だけを置き、vitest で確かめる。Edge Function 本体
// （koto-lottery-line-webhook/index.ts）が DB の読み書きと LINE / GitHub への通信を行う。

/** 抽選の申込上限（土日祝・夜間で 2 件まで）。court-crawler の LOTTERY_APPLY_LIMIT と同じ値。 */
export const LOTTERY_APPLY_LIMIT = 2;

/** 返信を解釈した結果。 */
export type ParsedReply =
  | { kind: "recommended" }
  | { kind: "numbers"; numbers: number[] }
  | { kind: "decline" }
  | { kind: "too_many"; count: number }
  | { kind: "unknown" };

/** 番号の並び（`,`・`、`・空白区切り）。NFKC のあとに当てるので全角の数字・記号も通る。 */
const NUMBERS_PATTERN = /^\d+(?:[,、\s]+\d+)*$/;

/**
 * 返信の本文を解釈する。全角・半角の違いをならし（NFKC）、前後の空白を除いてから読む。
 * `OK` → おすすめ、`NG` → 申し込まない、数字の並び → 番号（重複はまとめ、2 件まで）。
 * 番号が一覧にあるかどうかは、ここでは確かめない（{@link decideLotteryReply} で確かめる）。
 */
export function parseLotteryReply(text: string): ParsedReply {
  const normalized = text.normalize("NFKC").trim().toLowerCase();
  if (normalized === "ok") return { kind: "recommended" };
  if (normalized === "ng") return { kind: "decline" };
  if (!NUMBERS_PATTERN.test(normalized)) return { kind: "unknown" };
  const numbers = [...new Set(normalized.split(/[,、\s]+/).map(Number))];
  if (numbers.length > LOTTERY_APPLY_LIMIT) return { kind: "too_many", count: numbers.length };
  return { kind: "numbers", numbers };
}

// -----------------------------------------------------------------------------
// 回の状態との判断
// -----------------------------------------------------------------------------

/** 江東区スポーツネットの入口（court-crawler の KOTO_BASE_URL と同じ）。 */
export const KOTO_BASE_URL = "https://yoyaku.koto-sports.net/";

export type LotteryRoundStatus = "pending" | "approved" | "declined";
export type LotteryApplyStatus = "notified" | "approved" | "applying" | "applied" | "failed";
export type LotteryTimeBand = "morning" | "afternoon" | "night";

/** 判断に使う回（court_lottery_rounds の 1 行）。 */
export interface LotteryRoundView {
  id: string;
  /** 対象月の 1 日（`YYYY-MM-DD`）。 */
  targetMonth: string;
  status: LotteryRoundStatus;
  replyDeadlineAt: Date;
}

/** 判断に使う候補（court_lottery_candidates の 1 行）。 */
export interface LotteryCandidateView {
  id: string;
  listNo: number;
  facilityName: string;
  roomName: string;
  /** 利用日（`YYYY-MM-DD`）。 */
  slotDate: string;
  timeBand: LotteryTimeBand;
  recommended: boolean;
  applyStatus: LotteryApplyStatus;
}

export interface LotteryReplyInput {
  reply: ParsedReply;
  /** 返信を当てる回（最後に一覧を送った回）。なければ null。 */
  round: LotteryRoundView | null;
  /** その回の候補（番号の順）。 */
  candidates: readonly LotteryCandidateView[];
  now: Date;
  /** 申込ジョブを dry-run で起動する設定か（返事に書く）。 */
  dryRun: boolean;
}

/** 判断の結果。`reply` は LINE で返事する文面。 */
export type LotteryReplyDecision =
  /** 承認として記録し（回を approved・候補を approved に）、申込ジョブを起動する。 */
  | { action: "approve"; candidateIds: string[]; reply: string }
  /** 申し込まないとして記録する。 */
  | { action: "decline"; reply: string }
  /** 承認済みの回。記録は変えず、終わっていない候補があれば申込ジョブを起動し直す。 */
  | { action: "status"; dispatch: boolean; reply: string }
  /** 記録も起動もせず、返事だけする。 */
  | { action: "reply"; reply: string };

/** 申込がまだ終わっていない状況（申込ジョブが扱う）。 */
const UNFINISHED: ReadonlySet<LotteryApplyStatus> = new Set(["approved", "applying"]);

export function decideLotteryReply(input: LotteryReplyInput): LotteryReplyDecision {
  const { reply, round, candidates, now } = input;
  if (!round) return { action: "reply", reply: noRoundText() };
  if (now.getTime() >= round.replyDeadlineAt.getTime()) {
    return { action: "reply", reply: deadlinePassedText(round) };
  }

  if (round.status === "approved") {
    const dispatch = candidates.some((c) => UNFINISHED.has(c.applyStatus));
    const text = statusText(candidates, dispatch);
    return {
      action: "status",
      dispatch,
      reply: reply.kind === "decline" ? `${cannotCancelText()}\n\n${text}` : text,
    };
  }

  switch (reply.kind) {
    case "unknown":
      return { action: "reply", reply: helpText(round) };
    case "too_many":
      return { action: "reply", reply: tooManyText(reply.count) };
    case "decline":
      return round.status === "declined"
        ? { action: "reply", reply: alreadyDeclinedText() }
        : { action: "decline", reply: declinedText() };
    case "recommended": {
      const picked = candidates.filter((c) => c.recommended);
      if (picked.length === 0) return { action: "reply", reply: noRecommendationText() };
      return { action: "approve", candidateIds: picked.map((c) => c.id), reply: approvedText(picked, input.dryRun) };
    }
    case "numbers": {
      const byNo = new Map(candidates.map((c) => [c.listNo, c]));
      const missing = reply.numbers.filter((n) => !byNo.has(n));
      if (missing.length > 0) {
        return { action: "reply", reply: missingNumbersText(missing, candidates.length) };
      }
      const picked = reply.numbers.map((n) => byNo.get(n)!);
      return { action: "approve", candidateIds: picked.map((c) => c.id), reply: approvedText(picked, input.dryRun) };
    }
  }
}

// -----------------------------------------------------------------------------
// 返事の文面
// -----------------------------------------------------------------------------

const WEEKDAY_JA = ["日", "月", "火", "水", "木", "金", "土"] as const;

const TIME_BAND_LABEL: Record<LotteryTimeBand, string> = {
  morning: "午前",
  afternoon: "午後",
  night: "夜間",
};

/**
 * 施設の短い呼び名。court-crawler の `adapters/koto-sports/lottery-facilities.ts` の
 * shortName と同じにする（Edge Function からは import できないため複製。変えるときは両方）。
 */
const FACILITY_SHORT_NAME: Record<string, string> = {
  深川スポーツセンター: "深川",
  亀戸スポーツセンター: "亀戸",
  深川北スポーツセンター: "深川北",
  有明スポーツセンター: "有明",
  スポーツ会館: "会館",
  東砂スポーツセンター: "東砂",
};

const APPLY_STATUS_LABEL: Record<LotteryApplyStatus, string> = {
  notified: "未承認",
  approved: "申込待ち",
  applying: "申込中",
  applied: "申込済み",
  failed: "失敗",
};

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** `4/3(土)`（祝日の印は付けない。Edge Function に祝日の表を持たないため）。 */
function dateLabel(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return ymd;
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${m}/${d}(${WEEKDAY_JA[dow]})`;
}

/** `4/3(土) 午後 深川` */
export function slotLabel(c: Pick<LotteryCandidateView, "slotDate" | "timeBand" | "facilityName">): string {
  const name = FACILITY_SHORT_NAME[c.facilityName] ?? c.facilityName;
  return `${dateLabel(c.slotDate)} ${TIME_BAND_LABEL[c.timeBand]} ${name}`;
}

/** 返信の期限の表記（`12/31 23:30`・JST）。 */
function deadlineLabel(at: Date): string {
  const jst = new Date(at.getTime() + JST_OFFSET_MS);
  const hh = String(jst.getUTCHours()).padStart(2, "0");
  const mm = String(jst.getUTCMinutes()).padStart(2, "0");
  return `${jst.getUTCMonth() + 1}/${jst.getUTCDate()} ${hh}:${mm}`;
}

const HOW_TO_REPLY = [
  "返信の書き方:",
  "・OK … おすすめを申し込む",
  `・1,3 … 一覧の番号で選ぶ（${LOTTERY_APPLY_LIMIT} 件まで）`,
  "・NG … 今月は申し込まない",
].join("\n");

export function approvedText(picked: readonly LotteryCandidateView[], dryRun: boolean): string {
  return [
    `✅ 受け付けました。次の ${picked.length} 件を抽選に申し込みます。`,
    ...picked.map((c) => `${c.listNo}. ${slotLabel(c)}（半面）`),
    "いま申し込んである枠のうち、この内容にないものは取り消します。",
    "",
    "結果は数分〜20 分ほどで届きます。違う枠なら、申込のあとにスポーツネットで取り消してください。",
    ...(dryRun ? ["", "※ いまは dry-run の設定です。確定の直前で止まり、申込はしません。"] : []),
  ].join("\n");
}

export function declinedText(): string {
  return "今月は申し込みません。気が変わったら、期限までに OK か番号を送ってください。";
}

function alreadyDeclinedText(): string {
  return "「今月は申し込まない」で受付済みです。申し込むときは、期限までに OK か番号を送ってください。";
}

function cannotCancelText(): string {
  return `承認を受付済みのため、ここからは取り消せません。取消はスポーツネットの「抽選申込内容の確認と削除」で行ってください。\n${KOTO_BASE_URL}`;
}

export function statusText(candidates: readonly LotteryCandidateView[], restarting: boolean): string {
  const targets = candidates.filter((c) => c.applyStatus !== "notified");
  return [
    "承認を受付済みです。いまの申込状況:",
    ...targets.map((c) => `${c.listNo}. ${slotLabel(c)} → ${APPLY_STATUS_LABEL[c.applyStatus]}`),
    ...(restarting ? ["", "終わっていない申込を再開します。結果は数分〜20 分ほどで届きます。"] : []),
  ].join("\n");
}

function helpText(round: LotteryRoundView): string {
  return [
    "返信の書き方が分かりませんでした。",
    "",
    HOW_TO_REPLY,
    `期限: ${deadlineLabel(round.replyDeadlineAt)}`,
  ].join("\n");
}

function tooManyText(count: number): string {
  return `抽選の申込は ${LOTTERY_APPLY_LIMIT} 件までです（${count} 件ありました）。番号を ${LOTTERY_APPLY_LIMIT} つまでにして送り直してください。`;
}

function missingNumbersText(missing: readonly number[], total: number): string {
  const range = total > 0 ? `一覧の番号は 1〜${total} です。` : "一覧に候補がありません。";
  return `${missing.join("・")} 番は一覧にありません。${range}送り直してください。`;
}

function noRecommendationText(): string {
  return "今月はおすすめの候補がありません。スポーツネットで直接申し込んでください。\n" + KOTO_BASE_URL;
}

function deadlinePassedText(round: LotteryRoundView): string {
  return [
    `返信の受付を終えました（期限 ${deadlineLabel(round.replyDeadlineAt)}）。`,
    "申し込むときは、締切までにスポーツネットで直接申し込んでください。",
    KOTO_BASE_URL,
  ].join("\n");
}

function noRoundText(): string {
  return "いま受け付けている抽選はありません。候補の一覧は、毎月の締切の前日と当日の夜に届きます。";
}

/** 承認を DB に記録できなかったとき。 */
export function recordFailedText(): string {
  return [
    "⚠️ 返信の記録に失敗しました。申込は始めていません。",
    "少し待ってもう一度送るか、スポーツネットで直接申し込んでください。",
    KOTO_BASE_URL,
  ].join("\n");
}

/** 承認は記録できたが、申込ジョブを起動できなかったとき。 */
export function dispatchFailedText(): string {
  return [
    "⚠️ 承認は記録しましたが、申込を始められませんでした。",
    "もう一度何か送ると再開します。だめなときは、スポーツネットで直接申し込んでください。",
    KOTO_BASE_URL,
  ].join("\n");
}
