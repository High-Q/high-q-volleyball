/**
 * 抽選画面から読んだ枠を、候補にする枠だけに絞り込む（#398）。
 */
import { isTargetDay } from "../core/filter.js";
import { isMonitoredVenue } from "../adapters/koto-sports/config.js";
import {
  findLotteryFacility,
  isClosedOn,
} from "../adapters/koto-sports/lottery-facilities.js";
import { lotteryRatio, type LotteryCandidate, type TimeBand } from "./types.js";

/**
 * 抽選画面から読んだ 1 枠。時間帯が午前・午後・夜間のどれにも当たらない
 * つなぎ区分（午前・午後 / 午後・夜間 / 全日）は `timeBand: null` で表す。
 */
export type LotteryCell = Omit<LotteryCandidate, "timeBand"> & {
  timeBand: TimeBand | null;
};

/**
 * 候補にする枠だけを残す。
 * - 土曜・日曜・祝日の枠のみ
 * - 午前・午後・夜間のみ（つなぎ区分は除く）
 * - 大体育室 半面のみ
 * - 施設マスタにある施設で、その日が休館期間でないもの
 * - 枠数が 1 以上（倍率を計算できるもの）
 */
export function filterLotteryCandidates(
  cells: readonly LotteryCell[],
  isHoliday: (ymd: string) => boolean,
): LotteryCandidate[] {
  const out: LotteryCandidate[] = [];
  for (const c of cells) {
    if (c.timeBand === null) continue;
    if (!isTargetDay(c.slotDate, isHoliday)) continue;
    if (!isMonitoredVenue(c.roomName)) continue;
    const facility = findLotteryFacility(c.facilityName);
    if (!facility || isClosedOn(facility, c.slotDate)) continue;
    if (lotteryRatio(c) === null) continue;
    out.push({ ...c, timeBand: c.timeBand });
  }
  return out;
}
