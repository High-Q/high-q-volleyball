/**
 * 抽選の実行日と対象月の計算（#398）。実行環境のタイムゾーンに依存せず JST で判定する。
 *
 * 体育館の抽選申込期間は「利用月の 4 か月前の 20 日〜月末」（公社「スポーツ施設の予約方法」）。
 * 締切の日（末日）に、実行月の 4 か月後の月を対象として候補を洗い出す。
 */

/** 抽選の対象月は実行月の何か月後か。 */
export const LOTTERY_MONTHS_AHEAD = 4;

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** `now` の JST での暦日。 */
export function toJstYmd(now: Date): { year: number; month: number; day: number } {
  const jst = new Date(now.getTime() + JST_OFFSET_MS);
  return {
    year: jst.getUTCFullYear(),
    month: jst.getUTCMonth() + 1,
    day: jst.getUTCDate(),
  };
}

/**
 * JST で今日が月の末日か（翌日が 1 日か）。cron は「末日」を書けないため、
 * 28〜31 日に起動してこの判定で実行可否を決める。
 */
export function isLastDayOfMonthJst(now: Date): boolean {
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  return toJstYmd(tomorrow).day === 1;
}

/** JST の今月の末日（抽選申込の締切日）。手動実行の日でも締切は末日なので、通知にはこれを出す。 */
export function lastDayOfMonthJst(now: Date): { month: number; day: number } {
  const { year, month } = toJstYmd(now);
  // Date.UTC の日に 0 を渡すと前月の末日になる（month は 1 始まりなので翌月 0 日 = 今月末）。
  return { month, day: new Date(Date.UTC(year, month, 0)).getUTCDate() };
}

/** 抽選の対象月（JST の今月 + {@link LOTTERY_MONTHS_AHEAD} か月）。 */
export function lotteryTargetMonth(now: Date): { year: number; month: number } {
  const { year, month } = toJstYmd(now);
  const index = year * 12 + (month - 1) + LOTTERY_MONTHS_AHEAD;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 候補通知の定期起動での動き方（#399）。JST で明後日が 1 日なら `eve`（末日の前日）、
 * 明日が 1 日なら `final`（末日）、それ以外は `null`（何もしない）。cron は「末日」「前日」を
 * 書けないため、27〜31 日に起動してこの判定で決める。
 */
export function lotteryRunKind(now: Date): "eve" | "final" | null {
  if (isLastDayOfMonthJst(now)) return "final";
  if (toJstYmd(new Date(now.getTime() + 2 * DAY_MS)).day === 1) return "eve";
  return null;
}

/** JST の今月末日の `hh:mm`（JST）を UTC の Date にする。`hh` が 24 なら翌日 0:00。 */
function lastDayAtJst(now: Date, hh: number, mm: number): Date {
  const { year, month } = toJstYmd(now);
  const { day } = lastDayOfMonthJst(now);
  return new Date(Date.UTC(year, month - 1, day, hh, mm) - JST_OFFSET_MS);
}

/** 返信の期限（今月末日の 23:30 JST）。申込に数分かかるため、サイトの受付終了 24:00 より前に締める。 */
export function lotteryReplyDeadline(now: Date): Date {
  return lastDayAtJst(now, 23, 30);
}

/** 抽選申込の締切（今月末日の 24:00 JST）。これを過ぎたら申込ジョブは申し込まない。 */
export function lotteryApplyDeadline(now: Date): Date {
  return lastDayAtJst(now, 24, 0);
}

/**
 * 当選確認期間（#400）。抽選の日（利用月の 3 か月前の 1 日）の翌日から 7 日 24 時までに、
 * 当選した枠の利用申請をしないと当選は無効になる（公社「スポーツ施設の予約方法」）。
 * 1 月だけは 4 日から（年始のため）。
 */
const RESULT_MONTHS_AHEAD = 3;
const RESULT_LAST_DAY = 7;
/** 期限の前日のお知らせを送る日。 */
const RESULT_EVE_DAY = RESULT_LAST_DAY - 1;

/** 当選確認期間の初日（1 月は 4 日・それ以外は 2 日）。 */
function resultFirstDay(month: number): number {
  return month === 1 ? 4 : 2;
}

/**
 * 当選確認のお知らせの定期起動での動き方（#400）。JST で初日なら `first`、期限の前日（6 日）なら
 * `eve`、それ以外は `null`（何もしない）。cron は「1 月だけ 4 日」を書けないため、2・4・6 日に
 * 起動してこの判定で決める。
 */
export function lotteryResultRunKind(now: Date): "first" | "eve" | null {
  const { month, day } = toJstYmd(now);
  if (day === resultFirstDay(month)) return "first";
  if (day === RESULT_EVE_DAY) return "eve";
  return null;
}

/** 当選確認の対象月（JST の今月 + 3 か月。抽選の日の月から数える）。 */
export function lotteryResultTargetMonth(now: Date): { year: number; month: number } {
  const { year, month } = toJstYmd(now);
  const index = year * 12 + (month - 1) + RESULT_MONTHS_AHEAD;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** 利用申請の期限（JST の今月 7 日の 24:00）。 */
export function lotteryResultDeadline(now: Date): Date {
  const { year, month } = toJstYmd(now);
  return new Date(Date.UTC(year, month - 1, RESULT_LAST_DAY, 24, 0) - JST_OFFSET_MS);
}
