/**
 * 抽選候補の LINE 文面（#398）。
 * 1 つ目の吹き出しの先頭に対象月・締切・おすすめ 2 件、続けて全件の番号付き一覧。
 * 番号は並べ替えた順そのまま（#399 で「番号を返信して承認する」のに使う）。
 */
import { WEEKDAY_JA, dayOfWeekOfDate, parseYmd } from "../core/date.js";
import { KOTO_BASE_URL } from "../adapters/koto-sports/config.js";
import { findLotteryFacility } from "../adapters/koto-sports/lottery-facilities.js";
import { LINE_MESSAGES_MAX, LINE_TEXT_MAX } from "../notify/line.js";
import { LOTTERY_APPLY_LIMIT } from "./pick.js";
import {
  lotteryRatio,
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
  notify: "LINE 送信",
};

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

/** `1. 4/3(土) 午後 深川 応募6・枠2（3倍）` */
export function formatCandidateLine(
  c: LotteryCandidate,
  no: number,
  isHoliday: (ymd: string) => boolean,
): string {
  const name = findLotteryFacility(c.facilityName)?.shortName ?? c.facilityName;
  const ratio = lotteryRatio(c);
  const ratioLabel = ratio === null ? "-" : `${Number(ratio.toFixed(2))}倍`;
  return `${no}. ${dateLabel(c.slotDate, isHoliday)} ${TIME_BAND_LABEL[c.timeBand]} ${name} 応募${c.applicants}・枠${c.capacity}（${ratioLabel}）`;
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
    `締切: ${input.deadline}`,
    `候補 ${ranked.length} 件`,
    "",
    `⭐ おすすめ（申込は ${LOTTERY_APPLY_LIMIT} 件まで）`,
    ...recommended.map((c) => formatCandidateLine(c, numberOf(c), isHoliday)),
    "",
    "※ まだ申込はしていません。スポーツネットで申し込んでください。",
    KOTO_BASE_URL,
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
