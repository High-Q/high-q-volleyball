/**
 * 体育館抽選の施設マスタ（#398）。並べ替えの「施設の優先順」と休館期間の判定に使う。
 *
 * 配列の並びがそのまま優先順（オーナー確定）: 最寄り駅からの徒歩分数が短い順、
 * 同じ分数なら半面の利用料が安い順。値は年 1 回変わるかどうかなのでコードに持つ。
 *
 * 出典:
 * - 最寄り駅・徒歩: 江東区健康スポーツ公社 各施設ページ
 *   https://www.koto-hsc.or.jp/centerlist/sports_center1/ 〜 sports_center6/
 * - 利用料: 利用料金新旧対照表（令和 7 年 4 月 1 日利用分から）
 *   https://yoyaku.koto-sports.net/OkunaiRyokin.pdf
 *   大体育室・土日祝の午後（13:00〜17:00）の額。半面は「表記の半額」（ガイドブック p.10）
 * - 東砂の休館: 公社「東砂スポーツセンター改修工事（令和８～９年度）のお知らせ」
 *   休館 令和 8 年 10 月 1 日〜令和 10 年 4 月（予定）
 */

export interface LotteryFacility {
  /** スポーツネット上の施設名（{@link "./config".KOTO_TARGET_FACILITIES} と一致）。 */
  name: string;
  /** LINE の一覧で使う短い呼び名。 */
  shortName: string;
  /** 最寄り駅。 */
  nearestStation: string;
  /** 最寄り駅からの徒歩分数。 */
  walkMinutes: number;
  /** 大体育室 半面・土日祝 午後の利用料（円）。 */
  halfCourtFeeYen: number;
  /**
   * 休館期間（`YYYY-MM-DD`、両端を含む）。`until` が無ければ再開日未定として
   * `from` 以降をずっと休館とみなす（再開が決まったらここを直す）。
   */
  closure?: { from: string; until?: string };
}

export const LOTTERY_FACILITIES: readonly LotteryFacility[] = [
  {
    name: "深川スポーツセンター",
    shortName: "深川",
    nearestStation: "越中島",
    walkMinutes: 2,
    halfCourtFeeYen: 22175,
  },
  {
    name: "亀戸スポーツセンター",
    shortName: "亀戸",
    nearestStation: "亀戸水神",
    walkMinutes: 3,
    halfCourtFeeYen: 15525,
  },
  {
    name: "深川北スポーツセンター",
    shortName: "深川北",
    nearestStation: "木場",
    walkMinutes: 10,
    halfCourtFeeYen: 13225,
  },
  {
    name: "有明スポーツセンター",
    shortName: "有明",
    nearestStation: "お台場海浜公園",
    walkMinutes: 10,
    halfCourtFeeYen: 20375,
  },
  {
    name: "スポーツ会館",
    shortName: "会館",
    nearestStation: "西大島・住吉",
    walkMinutes: 12,
    halfCourtFeeYen: 18200,
  },
  {
    name: "東砂スポーツセンター",
    shortName: "東砂",
    nearestStation: "南砂町・大島",
    walkMinutes: 20,
    halfCourtFeeYen: 15525,
    closure: { from: "2026-10-01" },
  },
];

/** 施設名で施設マスタを引く。 */
export function findLotteryFacility(name: string): LotteryFacility | undefined {
  return LOTTERY_FACILITIES.find((f) => f.name === name);
}

/** 施設の優先順の位置（小さいほど優先）。マスタに無い施設は最後に回す。 */
export function facilityPriority(name: string): number {
  const i = LOTTERY_FACILITIES.findIndex((f) => f.name === name);
  return i === -1 ? Number.POSITIVE_INFINITY : i;
}

/** `ymd` がその施設の休館期間に含まれるか（`YYYY-MM-DD` は文字列比較で前後を判定できる）。 */
export function isClosedOn(facility: LotteryFacility, ymd: string): boolean {
  const c = facility.closure;
  if (!c) return false;
  if (ymd < c.from) return false;
  return c.until === undefined || ymd <= c.until;
}
