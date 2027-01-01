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

/**
 * 申込ジョブ（#399）の失敗した段階。
 * login: ログイン / navigate: 抽選画面・申込一覧への移動 / select: 枠の選択（日付・セル・半面）/
 * confirm: 申込内容確認と確定 / verify: 完了の確認（申込一覧に枠が出たか）/
 * cancel: 置き換えでの申込の取消 / store: DB / notify: LINE 送信
 */
export type LotteryApplyStage =
  | "login"
  | "navigate"
  | "cancel"
  | "select"
  | "confirm"
  | "verify"
  | "store"
  | "notify";

/** 候補ごとの申込の結果。 */
export type LotteryApplyOutcome =
  /** 確定し、申込一覧に枠が出たことを確かめた。 */
  | { kind: "applied" }
  /** 申込の前から申込一覧にあった（前回のジョブ・オーナーの手での申込）。確定はしていない。 */
  | { kind: "already_applied" }
  /** dry-run。申込内容確認まで進んで止めた。 */
  | { kind: "dry_run" }
  /** 確定は押したが、申込一覧に枠が見つからない（申込中のまま残す）。 */
  | { kind: "unverified" }
  /** 別のジョブが先に押さえていたので扱わなかった。 */
  | { kind: "skipped" }
  /** 失敗（段階と、LINE にだけ出す理由）。 */
  | { kind: "failed"; stage: LotteryApplyStage; reason: string };

/** 抽選の申込一覧・申込内容確認の 1 行（画面の表記のまま）。 */
export interface SlotView {
  /** 日付（`04/03(土)` や `2027/04/03`）。 */
  monthDay: string;
  /** 時間（`13:00～17:00`）。 */
  time: string;
  /** 室場名（`深川スポーツセンター大体育室 半面（最小：半面）`）。 */
  roomText: string;
  /** 申込状態（申込一覧だけ。例: `申込中`）。 */
  status?: string;
}

/** 置き換えで取り消す申込 1 件の結果。 */
export type LotteryCancelOutcome =
  /** 取り消し、申込一覧から消えた（または取消済みになった）ことを確かめた。 */
  | { kind: "cancelled" }
  /** dry-run。取消の確認画面まで進んで止めた。 */
  | { kind: "cancel_dry_run" }
  /** 取消を確定したが、申込一覧でまだ有効に見える。 */
  | { kind: "cancel_unverified" }
  /** 失敗（段階と、LINE にだけ出す理由）。 */
  | { kind: "cancel_failed"; stage: LotteryApplyStage; reason: string };

/**
 * 当選確認のお知らせ（#400）の失敗した段階。
 * login: ログイン / navigate: 結果の画面への移動 / parse: 結果の読み取り / notify: LINE 送信
 */
export type LotteryResultStage = "login" | "navigate" | "parse" | "notify";

/**
 * 抽選の結果の 1 行の状態（#400）。
 * won_pending: 当選・利用申請がまだ / won_requested: 当選・利用申請済み / lost: 落選 /
 * unknown: 画面の表記から決められない（当たっているかもしれないものとして扱う）
 */
export type LotteryResultStatus = "won_pending" | "won_requested" | "lost" | "unknown";

/** 抽選の結果の 1 行（画面の表記 `status` のまま＋状態）。 */
export interface LotteryResultRow extends SlotView {
  /** 画面の状態の表記（LINE の「読み取れない表記」にそのまま載せる）。 */
  status: string;
  result: LotteryResultStatus;
}
