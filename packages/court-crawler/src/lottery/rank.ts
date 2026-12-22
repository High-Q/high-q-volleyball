/**
 * 抽選候補の並べ替え（#398）。基準を上から順に比べる（点数の足し合わせはしない）。
 *
 * 1. 時間帯: 午後 → 午前 → 夜間
 * 2. 倍率（応募数 ÷ 枠数）の低い順
 * 3. 曜日: 土曜 → 日曜 → 祝日（土日に重なる祝日はその曜日として数える）
 * 4. 施設の優先順（施設マスタの並び）
 * 5. 日付の早い順（同じ入力で常に同じ順序にするため）
 */
import { dayOfWeekOfDate } from "../core/date.js";
import { facilityPriority } from "../adapters/koto-sports/lottery-facilities.js";
import { lotteryRatio, type LotteryCandidate, type TimeBand } from "./types.js";

const TIME_BAND_ORDER: Record<TimeBand, number> = {
  afternoon: 0,
  morning: 1,
  night: 2,
};

/** 曜日の順位。土 0 → 日 1 → 平日の祝日 2 →（候補には来ない）平日 3。 */
function dayKindOrder(ymd: string, isHoliday: (ymd: string) => boolean): number {
  const dow = dayOfWeekOfDate(ymd);
  if (dow === 6) return 0;
  if (dow === 0) return 1;
  return isHoliday(ymd) ? 2 : 3;
}

/** 並べ替えた新しい配列を返す（入力は書き換えない）。 */
export function rankLotteryCandidates(
  candidates: readonly LotteryCandidate[],
  isHoliday: (ymd: string) => boolean,
): LotteryCandidate[] {
  const ratio = (x: LotteryCandidate) => lotteryRatio(x) ?? Number.POSITIVE_INFINITY;
  return [...candidates].sort(
    (a, b) =>
      TIME_BAND_ORDER[a.timeBand] - TIME_BAND_ORDER[b.timeBand] ||
      ratio(a) - ratio(b) ||
      dayKindOrder(a.slotDate, isHoliday) - dayKindOrder(b.slotDate, isHoliday) ||
      facilityPriority(a.facilityName) - facilityPriority(b.facilityName) ||
      a.slotDate.localeCompare(b.slotDate) ||
      a.roomName.localeCompare(b.roomName),
  );
}
