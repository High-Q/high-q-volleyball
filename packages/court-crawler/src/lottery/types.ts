/**
 * 体育館抽選の候補を表すドメイン型（#398）。
 * 抽選画面の 1 枠（日付 × 施設・室場 × 時間帯）と、その枠数・応募数を持つ。
 */

/**
 * 候補にする時間帯（つなぎ区分「午前・午後 / 午後・夜間 / 全日」は持たない）。
 * 午前 9:00〜12:00 / 午後 13:00〜17:00 / 夜間 18:00〜21:30（ガイドブック p.13）。
 */
export type TimeBand = "morning" | "afternoon" | "night";

/** 抽選の候補 1 件。 */
export interface LotteryCandidate {
  /** 施設名（例: "深川スポーツセンター"）。 */
  facilityName: string;
  /** 室場名（例: "大体育室"。抽選の表は室場単位で、半面は申込時に選ぶ）。 */
  roomName: string;
  /** 利用日。`YYYY-MM-DD`（JST の暦日）。 */
  slotDate: string;
  /** 時間帯。 */
  timeBand: TimeBand;
  /** 抽選の枠数。 */
  capacity: number;
  /** 抽選の応募数。 */
  applicants: number;
}

/** 倍率（応募数 ÷ 枠数）。枠数が 0 以下なら計算できないので null。 */
export function lotteryRatio(c: Pick<LotteryCandidate, "capacity" | "applicants">): number | null {
  if (!(c.capacity > 0)) return null;
  return c.applicants / c.capacity;
}

/**
 * 失敗した段階（LINE の失敗通知に出す）。
 * login: ログイン / navigate: 抽選画面への移動 / target_month: 対象月の確認 /
 * parse: 枠の読み取り / store: DB（候補の保存・回の読み取り。#399） / notify: LINE 送信
 */
export type LotteryStage = "login" | "navigate" | "target_month" | "parse" | "store" | "notify";
