/**
 * 抽選候補の LINE 文面（#398・#399）。
 * 1 つ目の吹き出しの先頭に対象月・締切・おすすめ 2 件・返信の書き方、続けて全件の番号付き一覧。
 * 番号は並べ替えた順そのまま（返信の番号はこの一覧で引く）。
 */
import { WEEKDAY_JA, dayOfWeekFromYmd, dayOfWeekOfDate, parseYmd } from "../core/date.js";
import { KOTO_BASE_URL } from "../adapters/koto-sports/config.js";
import { findLotteryFacility } from "../adapters/koto-sports/lottery-facilities.js";
import { LINE_MESSAGES_MAX, LINE_TEXT_MAX } from "../notify/line.js";
import { LOTTERY_APPLY_LIMIT } from "./pick.js";
import type { LotteryApplyStatus, LotteryRoundStatus, StoredCandidate } from "../store/lottery-store.js";
import { appliedSlotLabel } from "./applied.js";
import {
  lotteryRatio,
  type LotteryApplyOutcome,
  type LotteryApplyStage,
  type LotteryCancelOutcome,
  type LotteryResultRow,
  type LotteryResultStage,
  type SlotView,
  type LotteryCandidate,
  type LotteryStage,
  type TimeBand,
} from "./types.js";

/** 1 回の push で送れる吹き出しの最大数（LINE Messaging API）。 */
export const MAX_BUBBLES = LINE_MESSAGES_MAX;

/** 吹き出し末尾の「ほか N 件は省略」を入れる余白。 */
const OMISSION_RESERVE = 40;

const TIME_BAND_LABEL: Record<TimeBand, string> = {
  morning: "午前",
  afternoon: "午後",
  night: "夜間",
};

const STAGE_LABEL: Record<LotteryStage, string> = {
  login: "ログイン",
  navigate: "抽選画面への移動",
  target_month: "対象月の確認",
  parse: "枠の読み取り",
  store: "DB",
  notify: "LINE 送信",
};

const APPLY_STATUS_LABEL: Record<LotteryApplyStatus, string> = {
  notified: "未承認",
  approved: "申込待ち",
  applying: "申込中",
  applied: "申込済み",
  failed: "失敗",
};

/** 返信の書き方（LINE 返信の窓口 `supabase/functions/_shared/lottery-reply.ts` の解釈と合わせる）。 */
function howToReply(replyDeadline: string): string[] {
  return [
    "📝 返信で申し込めます",
    "・OK … おすすめを申し込む",
    `・1,3 … 一覧の番号で選ぶ（${LOTTERY_APPLY_LIMIT} 件まで）`,
    "・NG … 今月は申し込まない",
    `返信の期限: ${replyDeadline}`,
  ];
}

/** 失敗理由の最大文字数（LINE で読める長さに収める）。 */
const REASON_MAX = 300;

export interface TargetMonth {
  year: number;
  month: number;
}

function monthLabel(t: TargetMonth): string {
  return `${t.year}年${t.month}月分`;
}

/** `4/3(土)`。平日の祝日は `4/29(木・祝)`。 */
function dateLabel(ymd: string, isHoliday: (ymd: string) => boolean): string {
  const p = parseYmd(ymd);
  const dow = dayOfWeekOfDate(ymd);
  if (!p || dow === null) return ymd;
  const weekend = dow === 0 || dow === 6;
  const suffix = !weekend && isHoliday(ymd) ? "・祝" : "";
  return `${p.month}/${p.day}(${WEEKDAY_JA[dow]}${suffix})`;
}

/** `1. 4/3(土) 午後 深川`（申込状況など、倍率の要らない行）。 */
export function formatSlotLine(
  c: Pick<LotteryCandidate, "facilityName" | "slotDate" | "timeBand">,
  no: number,
  isHoliday: (ymd: string) => boolean,
): string {
  const name = findLotteryFacility(c.facilityName)?.shortName ?? c.facilityName;
  return `${no}. ${dateLabel(c.slotDate, isHoliday)} ${TIME_BAND_LABEL[c.timeBand]} ${name}`;
}

/** `1. 4/3(土) 午後 深川 応募6・枠2（3倍）` */
export function formatCandidateLine(
  c: LotteryCandidate,
  no: number,
  isHoliday: (ymd: string) => boolean,
): string {
  const ratio = lotteryRatio(c);
  const ratioLabel = ratio === null ? "-" : `${Number(ratio.toFixed(2))}倍`;
  return `${formatSlotLine(c, no, isHoliday)} 応募${c.applicants}・枠${c.capacity}（${ratioLabel}）`;
}

export interface LotteryMessageInput {
  target: TargetMonth;
  /** 締切の表記（例: "12/31 中"）。 */
  deadline: string;
  /** 並べ替え済みの全候補。 */
  ranked: readonly LotteryCandidate[];
  /** おすすめ（`ranked` の要素）。 */
  recommended: readonly LotteryCandidate[];
  isHoliday: (ymd: string) => boolean;
  /**
   * 返信の受付。`deadline` は返信の期限の表記（例: "12/31 23:30"）、`resent` は前日に送った
   * 一覧を送り直すとき。null は候補の保存に失敗して、返信で申し込めないとき。
   */
  reply: { deadline: string; resent: boolean } | null;
  /**
   * 対象月のいまの申込（有効なものだけ）。null は申込一覧を読めなかったとき。
   * 省略すると「いまの申込」の段落を出さない。
   */
  currentApplications?: readonly SlotView[] | null;
}

function currentApplicationsLines(
  current: readonly SlotView[] | null | undefined,
  replyAvailable: boolean,
): string[] {
  if (current === undefined) return [];
  if (current === null) return ["📌 いまの申込を読めませんでした（スポーツネットの申込一覧で確かめてください）", ""];
  if (current.length === 0) return ["📌 いまの申込: なし", ""];
  return [
    `📌 いまの申込（${current.length} 件）`,
    ...current.map((v) => `・${appliedSlotLabel(v)}`),
    ...(replyAvailable ? ["返信すると、この内容に置き換えます（承認にない申込は取り消します）。"] : []),
    "",
  ];
}

/**
 * 候補の通知を吹き出しの配列にする。各吹き出しは LINE の文字数上限に収め、
 * 行の途中では切らない。{@link MAX_BUBBLES} に収まらない分は件数だけ書いて省略する。
 */
export function formatLotteryMessages(input: LotteryMessageInput): string[] {
  const { ranked, recommended, isHoliday } = input;
  const numberOf = (c: LotteryCandidate) => ranked.indexOf(c) + 1;

  const header = [
    `🏐 体育館抽選の候補（${monthLabel(input.target)}）`,
    ...(input.reply?.resent ? ["🔄 最新の倍率で送り直しました。番号はこの一覧のものです。"] : []),
    `締切: ${input.deadline}`,
    `候補 ${ranked.length} 件`,
    "",
    `⭐ おすすめ（申込は ${LOTTERY_APPLY_LIMIT} 件まで）`,
    ...recommended.map((c) => formatCandidateLine(c, numberOf(c), isHoliday)),
    "",
    ...currentApplicationsLines(input.currentApplications, !!input.reply),
    ...(input.reply
      ? howToReply(input.reply.deadline)
      : ["⚠️ 今回は返信での申込が使えません（記録に失敗しました）。スポーツネットで申し込んでください。", KOTO_BASE_URL]),
    "",
    "— 候補一覧 —",
  ].join("\n");

  const limit = LINE_TEXT_MAX - OMISSION_RESERVE;
  const bubbles: string[] = [];
  let current = header;
  for (const [i, c] of ranked.entries()) {
    const line = formatCandidateLine(c, i + 1, isHoliday);
    const next = `${current}\n${line}`;
    if (next.length <= limit) {
      current = next;
      continue;
    }
    if (bubbles.length + 1 === MAX_BUBBLES) {
      bubbles.push(`${current}\n…ほか ${ranked.length - i} 件は省略`);
      return bubbles;
    }
    bubbles.push(current);
    current = `（続き）\n${line}`;
  }
  bubbles.push(current);
  return bubbles;
}

/** 枠は読み取れたが、条件に合う候補が 0 件だったときの文面。 */
export function formatNoCandidatesMessage(input: {
  target: TargetMonth;
  deadline: string;
  scannedCells: number;
}): string {
  return [
    `🏐 体育館抽選の候補（${monthLabel(input.target)}）`,
    `締切: ${input.deadline}`,
    "",
    "条件に合う枠がありませんでした（土日祝・大体育室 半面・午前/午後/夜間）。",
    `読み取れた枠: ${input.scannedCells} 件`,
    KOTO_BASE_URL,
  ].join("\n");
}

/** 文中に含まれる秘密情報（環境変数の値）を `***` に伏せる。空文字は無視する。 */
export function redactSecrets(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const s of secrets) {
    if (s) out = out.split(s).join("***");
  }
  return out;
}

/**
 * 失敗の文面。段階名・短い理由・手で申し込むための入口 URL を書く。
 * 理由に秘密情報（環境変数の値）が混ざっていても `***` に伏せる。
 */
export function formatFailureMessage(input: {
  stage: LotteryStage;
  reason: string;
  secrets: readonly string[];
}): string {
  let reason = redactSecrets(input.reason, input.secrets);
  if (reason.length > REASON_MAX) reason = `${reason.slice(0, REASON_MAX)}…`;
  return [
    "⚠️ 体育館抽選の候補づくりに失敗しました",
    `段階: ${STAGE_LABEL[input.stage]}`,
    `理由: ${reason}`,
    "",
    "締切に間に合うよう、スポーツネットで直接申し込んでください。",
    KOTO_BASE_URL,
  ].join("\n");
}

/** 末日の夜遅くの再通知（まだ返信がない月）。番号は保存した一覧のもの。 */
export function formatReminderMessage(input: {
  target: TargetMonth;
  replyDeadline: string;
  recommended: readonly StoredCandidate[];
  isHoliday: (ymd: string) => boolean;
}): string {
  return [
    `⏰ 体育館抽選（${monthLabel(input.target)}）にまだ返信がありません`,
    "返信がなければ、今月は申し込みません。",
    "",
    `⭐ おすすめ`,
    ...input.recommended.map((c) => formatCandidateLine(c, c.listNo, input.isHoliday)),
    "",
    ...howToReply(input.replyDeadline),
  ].join("\n");
}

/** 承認済みなのに申込が終わっていない候補があるとき（再通知の時刻に送る）。 */
export function formatUnfinishedMessage(input: {
  target: TargetMonth;
  candidates: readonly StoredCandidate[];
  isHoliday: (ymd: string) => boolean;
}): string {
  const unfinished = input.candidates.filter(
    (c) => c.applyStatus === "approved" || c.applyStatus === "applying",
  );
  return [
    `⚠️ 体育館抽選（${monthLabel(input.target)}）の申込が終わっていません`,
    ...unfinished.map((c) => `${formatSlotLine(c, c.listNo, input.isHoliday)} → ${APPLY_STATUS_LABEL[c.applyStatus]}`),
    "",
    "何か返信すると申込を再開します。締切（今日中）までに終わらなければ、スポーツネットで申し込んでください。",
    KOTO_BASE_URL,
  ].join("\n");
}

/** 返信済みの月に一覧を送ろうとしたとき（手動実行）の、いまの状況。 */
export function formatRoundStatusMessage(input: {
  target: TargetMonth;
  status: LotteryRoundStatus;
  candidates: readonly StoredCandidate[];
  isHoliday: (ymd: string) => boolean;
}): string {
  const head = `🏐 体育館抽選（${monthLabel(input.target)}）`;
  if (input.status === "declined") {
    return [head, "「今月は申し込まない」と返信済みです。一覧は送り直していません。"].join("\n");
  }
  const targets = input.candidates.filter((c) => c.applyStatus !== "notified");
  return [
    head,
    "承認を受付済みのため、一覧は送り直していません。いまの申込状況:",
    ...targets.map((c) => `${formatSlotLine(c, c.listNo, input.isHoliday)} → ${APPLY_STATUS_LABEL[c.applyStatus]}`),
  ].join("\n");
}

const APPLY_STAGE_LABEL: Record<LotteryApplyStage, string> = {
  login: "ログイン",
  navigate: "抽選画面・申込一覧への移動",
  cancel: "申込の取消",
  select: "枠の選択",
  confirm: "申込内容確認と確定",
  verify: "完了の確認",
  store: "DB",
  notify: "LINE 送信",
};

/** 候補ごとの申込の結果（{@link formatApplyResultMessage} の入力）。 */
export interface LotteryApplyResult {
  candidate: StoredCandidate;
  outcome: LotteryApplyOutcome;
  /** 申込の時点で抽選の表に出ていた応募数・枠数（読めたときだけ）。 */
  counts?: { applicants: number; capacity: number } | undefined;
}

function outcomeLabel(r: LotteryApplyResult, secrets: readonly string[]): string {
  const o = r.outcome;
  switch (o.kind) {
    case "applied":
      return r.counts
        ? `申込済み（申込時 応募${r.counts.applicants}・枠${r.counts.capacity}）`
        : "申込済み";
    case "already_applied":
      return "申込済み（申込一覧にありました）";
    case "dry_run":
      return "申込内容確認まで進みました（確定していません）";
    case "unverified":
      return "確認できず（確定は押しました）";
    case "skipped":
      return "別の実行で処理中";
    case "failed": {
      let reason = redactSecrets(o.reason, secrets);
      if (reason.length > REASON_MAX) reason = `${reason.slice(0, REASON_MAX)}…`;
      return `失敗（${APPLY_STAGE_LABEL[o.stage]}）: ${reason}`;
    }
  }
}

/** 置き換えで取り消す申込 1 件の結果（{@link formatApplyResultMessage} の入力）。 */
export interface LotteryCancelResult {
  row: SlotView;
  outcome: LotteryCancelOutcome;
}

function cancelLabel(r: LotteryCancelResult, secrets: readonly string[]): string {
  const o = r.outcome;
  switch (o.kind) {
    case "cancelled":
      return "取消済み";
    case "cancel_dry_run":
      return "取消の確認画面まで進みました（取り消していません）";
    case "cancel_unverified":
      return "取消を確認できず（確定は押しました）";
    case "cancel_failed": {
      let reason = redactSecrets(o.reason, secrets);
      if (reason.length > REASON_MAX) reason = `${reason.slice(0, REASON_MAX)}…`;
      return `取消に失敗（${APPLY_STAGE_LABEL[o.stage]}）: ${reason}`;
    }
  }
}

/** 申込ジョブの結果（置き換えの取消と、候補ごとの申込）を 1 通にまとめる。 */
export function formatApplyResultMessage(input: {
  target: TargetMonth;
  results: readonly LotteryApplyResult[];
  cancellations?: readonly LotteryCancelResult[];
  dryRun: boolean;
  isHoliday: (ymd: string) => boolean;
  secrets?: readonly string[];
}): string {
  const secrets = input.secrets ?? [];
  const lines = [
    input.dryRun
      ? `🧪 体育館抽選の申込 dry-run（${monthLabel(input.target)}）`
      : `🏐 体育館抽選の申込結果（${monthLabel(input.target)}）`,
    ...input.results.map(
      (r) => `${formatSlotLine(r.candidate, r.candidate.listNo, input.isHoliday)} → ${outcomeLabel(r, secrets)}`,
    ),
    "",
  ];
  const cancellations = input.cancellations ?? [];
  if (cancellations.length > 0) {
    lines.push(
      "🗑 承認にない申込の取消（置き換え）",
      ...cancellations.map((c) => `・${appliedSlotLabel(c.row)} → ${cancelLabel(c, secrets)}`),
      "",
    );
  }
  const cancelledAny = cancellations.some((c) => c.outcome.kind === "cancelled");
  const notApplied = input.results.some((r) => r.outcome.kind === "failed" || r.outcome.kind === "unverified");
  if (cancelledAny && notApplied) {
    lines.push(
      "⚠️ 取り消したのに申し込めなかった枠があります。締切までにスポーツネットで申し込み直してください。",
    );
  }
  if (input.dryRun) {
    lines.push("※ dry-run のため確定していません。抽選サイトの申込状況は変わっていません。");
  }
  if (input.results.some((r) => r.outcome.kind === "unverified")) {
    lines.push("⚠️ 申込できたか分からない枠があります。スポーツネットの申込一覧を確かめてください。");
  }
  if (input.results.some((r) => r.outcome.kind === "failed")) {
    lines.push("失敗した枠は、締切までにスポーツネットで直接申し込めます。");
  }
  lines.push(
    "申込の確認・取消はスポーツネットの「抽選申込内容の確認と削除」から。",
    KOTO_BASE_URL,
  );
  return lines.join("\n");
}

/** 申込ジョブ全体の失敗（ログインできない等）の文面。 */
export function formatApplyFailureMessage(input: {
  stage: LotteryApplyStage;
  reason: string;
  secrets: readonly string[];
}): string {
  let reason = redactSecrets(input.reason, input.secrets);
  if (reason.length > REASON_MAX) reason = `${reason.slice(0, REASON_MAX)}…`;
  return [
    "⚠️ 体育館抽選の申込に失敗しました（申込はしていません）",
    `段階: ${APPLY_STAGE_LABEL[input.stage]}`,
    `理由: ${reason}`,
    "",
    "何か返信すると申込をやり直します。締切に間に合わないときは、スポーツネットで直接申し込んでください。",
    KOTO_BASE_URL,
  ].join("\n");
}

/**
 * 申込ジョブがサイトの停止時間帯に始まったときの文面（#421）。失敗ではないので段階や理由は書かず、
 * 返信し直せば申し込めることを伝える（候補は承認済みのまま残る）。
 */
export function formatSiteClosedMessage(input: { target: TargetMonth }): string {
  return [
    `🌙 体育館抽選の申込（${monthLabel(input.target)}）: 申込はしていません`,
    "江東区スポーツネットが止まっている時間（0:00〜6:00）のため、申し込めませんでした。",
    "",
    "6:00 以降に何か返信すると申し込みます（締切は末日 24:00）。",
  ].join("\n");
}

/**
 * 文面をログに出すとき（KOTO_LOTTERY_PRINT）用に、オーナーの申込にあたる行を伏せる。
 * 「いまの申込」の枠の行と、申込状況の行（`… → 申込済み` など）。public な Actions のログに
 * オーナーの申込（日付・施設）を出さないため（design 決定 8）。候補一覧の行は公開の空き状況なので残す。
 */
export function maskCurrentApplications(text: string): string {
  const lines = text.split("\n");
  const out: string[] = [];
  let inSection = false;
  let masked = false;
  for (const line of lines) {
    if (line.startsWith("📌 いまの申込（")) {
      inSection = true;
      masked = false;
      out.push(line);
      continue;
    }
    if (inSection && line.startsWith("・")) {
      if (!masked) out.push("・（ログでは伏せています）");
      masked = true;
      continue;
    }
    inSection = false;
    out.push(line.includes(" → ") ? "（ログでは伏せています）" : line);
  }
  return out.join("\n");
}

// ---------------------------------------------------------------------------
// 当選確認のお知らせ（#400）
// ---------------------------------------------------------------------------

const RESULT_STAGE_LABEL: Record<LotteryResultStage, string> = {
  login: "ログイン",
  navigate: "結果の画面への移動",
  parse: "結果の読み取り",
  notify: "LINE 送信",
};

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/**
 * 利用申請の期限（翌日 0:00 JST の Date）を `1/7(木) 24:00` と書く。
 * サイトの案内が「7 日 24 時」なので、その書き方に合わせる。
 */
export function formatResultDeadline(deadline: Date): string {
  const day = new Date(deadline.getTime() + JST_OFFSET_MS - 1);
  const y = day.getUTCFullYear();
  const m = day.getUTCMonth() + 1;
  const d = day.getUTCDate();
  return `${m}/${d}(${WEEKDAY_JA[dayOfWeekFromYmd(y, m, d)]}) 24:00`;
}

const RESULT_DEADLINE_NOTE = "申請しないと当選は無効になります";
const RESULT_DECLINE_NOTE = "※ 当選の辞退は取り消しできません。押さないようにしてください。";

function resultSlot(r: LotteryResultRow): string {
  return `・${appliedSlotLabel(r)}`;
}

function unknownSection(rows: readonly LotteryResultRow[]): string[] {
  const unknown = rows.filter((r) => r.result === "unknown");
  if (unknown.length === 0) return [];
  return [
    "",
    "【読み取れない表記】",
    ...unknown.map((r) => `${resultSlot(r)} … 状態「${r.status || "（空）"}」`),
    "当選しているかもしれません。サイトで確かめてください。",
  ];
}

/**
 * 当選確認期間の初日の文面。対象の月・期限・当選（申請の有無つき）・落選・読めない行。
 * 当選がなければ「当選はありませんでした」、申込がなければその旨を書く。
 */
export function formatResultFirstMessage(input: {
  target: TargetMonth;
  deadline: Date;
  rows: readonly LotteryResultRow[];
}): string {
  const { rows } = input;
  const won = rows.filter((r) => r.result === "won_pending" || r.result === "won_requested");
  const pending = won.filter((r) => r.result === "won_pending");
  const lost = rows.filter((r) => r.result === "lost");
  const hasUnknown = rows.some((r) => r.result === "unknown");

  let summary: string;
  if (rows.length === 0) summary = "この月の抽選の申込はありませんでした。";
  else if (pending.length > 0) summary = `当選 ${won.length} 件。期限までに、スポーツネットで利用申請をしてください。`;
  else if (won.length > 0) summary = `当選 ${won.length} 件。すべて利用申請済みです。`;
  else if (hasUnknown) summary = "状態を読み取れない枠があります。サイトで結果を確かめてください。";
  else summary = "当選はありませんでした。";

  const lines = [
    `🏐 体育館抽選の結果（${monthLabel(input.target)}）`,
    summary,
    `利用申請の期限: ${formatResultDeadline(input.deadline)}（${RESULT_DEADLINE_NOTE}）`,
  ];
  if (won.length > 0) {
    lines.push(
      "",
      "【当選】",
      ...won.map((r) => `${resultSlot(r)}（${r.result === "won_pending" ? "まだ申請していません" : "申請済み"}）`),
    );
  }
  if (lost.length > 0) lines.push("", "【落選】", ...lost.map(resultSlot));
  lines.push(...unknownSection(rows));
  if (rows.length > 0) lines.push("", `▶ ${KOTO_BASE_URL}`, RESULT_DECLINE_NOTE);
  return lines.join("\n");
}

/** 期限の前日の文面。まだ申請していない当選と、読めない行だけを書く（送るかは呼び出し側が決める）。 */
export function formatResultEveMessage(input: {
  target: TargetMonth;
  deadline: Date;
  rows: readonly LotteryResultRow[];
}): string {
  const pending = input.rows.filter((r) => r.result === "won_pending");
  const lines = [
    `⏰ 明日 ${formatResultDeadline(input.deadline)} が利用申請の期限です（${monthLabel(input.target)}の体育館抽選）`,
    `${RESULT_DEADLINE_NOTE}。`,
  ];
  if (pending.length > 0) lines.push("", "【まだ申請していない当選】", ...pending.map(resultSlot));
  lines.push(...unknownSection(input.rows), "", `▶ ${KOTO_BASE_URL}`, RESULT_DECLINE_NOTE);
  return lines.join("\n");
}

/**
 * 結果を読み取れなかったときの文面（design 決定 2）。黙らずに期限を知らせ、サイトで確かめてもらう。
 * 理由に秘密情報（環境変数の値）が混ざっていても `***` に伏せる。
 */
export function formatResultFailureMessage(input: {
  kind: "first" | "eve";
  target: TargetMonth;
  deadline: Date;
  stage: LotteryResultStage;
  reason: string;
  secrets: readonly string[];
}): string {
  let reason = redactSecrets(input.reason, input.secrets);
  if (reason.length > REASON_MAX) reason = `${reason.slice(0, REASON_MAX)}…`;
  const deadline = formatResultDeadline(input.deadline);
  return [
    input.kind === "eve"
      ? `⏰ 明日 ${deadline} が利用申請の期限です（${monthLabel(input.target)}の体育館抽選）`
      : `⚠️ 体育館抽選の結果（${monthLabel(input.target)}）を読み取れませんでした`,
    `段階: ${RESULT_STAGE_LABEL[input.stage]}`,
    `理由: ${reason}`,
    "",
    `利用申請の期限: ${deadline}（${RESULT_DEADLINE_NOTE}）`,
    "当選しているかもしれないので、スポーツネットで結果を確かめてください。",
    `▶ ${KOTO_BASE_URL}`,
  ].join("\n");
}

/**
 * 当選確認の文面をログに出すとき（KOTO_LOTTERY_PRINT）用に、枠の行（`・` で始まる行）を伏せる。
 * public な Actions のログにオーナーの申込・当選（日付・施設）を出さないため（design 決定 7）。
 */
export function maskResultSlots(text: string): string {
  return text
    .split("\n")
    .map((line) => (line.startsWith("・") ? "・（ログでは伏せています）" : line))
    .join("\n");
}
