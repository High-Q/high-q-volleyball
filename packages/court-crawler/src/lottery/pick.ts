/**
 * おすすめ候補の選定（#398）。抽選の申込上限（土日祝・夜間で 2 件）に合わせて 2 件選ぶ。
 */
import type { LotteryCandidate } from "./types.js";

/** 抽選の申込上限（土曜・日曜・休日・ナイター利用分。ガイドブック p.6）。 */
export const LOTTERY_APPLY_LIMIT = 2;

/**
 * 並べ替え済みの候補から、おすすめ 2 件を選ぶ。
 * 1 件目は最上位。2 件目は 1 件目と別の日の最上位で、別の日が無いときだけ同じ日の次点にする
 * （両方当たれば練習日が 2 回とれるため。オーナー確定）。
 */
export function pickRecommendations(
  ranked: readonly LotteryCandidate[],
): LotteryCandidate[] {
  const [first, ...rest] = ranked;
  if (!first) return [];
  const second = rest.find((x) => x.slotDate !== first.slotDate) ?? rest[0];
  return second ? [first, second] : [first];
}
