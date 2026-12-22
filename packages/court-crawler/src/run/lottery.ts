/**
 * 体育館抽選の候補づくりのオーケストレーション（#398・施設の画面操作は注入）。
 * 末日判定 → ログイン → 抽選画面へ移動 → 対象月の確認 → 読み取り → 絞り込み →
 * 並べ替え → おすすめ → LINE 送信 を結線する。
 *
 * 失敗は段階ごとに捕まえ、段階名つきで LINE と reporter（Sentry）に送る（黙って失敗しない）。
 * 本機能は申込を行わない（driver に申込を確定する操作を持たせない）。
 */
import { reportCrawlFailure, type CrawlFailureKind, type FailureReporter } from "../core/failure.js";
import { filterLotteryCandidates, type LotteryCell } from "../lottery/filter.js";
import { rankLotteryCandidates } from "../lottery/rank.js";
import { pickRecommendations } from "../lottery/pick.js";
import { isLastDayOfMonthJst, lastDayOfMonthJst, lotteryTargetMonth } from "../lottery/schedule.js";
import {
  formatFailureMessage,
  formatLotteryMessages,
  formatNoCandidatesMessage,
  redactSecrets,
  type TargetMonth,
} from "../lottery/format.js";
import type { LotteryStage } from "../lottery/types.js";
import type { LinePushResult } from "../notify/line.js";

/** 抽選画面の操作（施設アダプタが実装する）。読み取りだけで、申込は行わない。 */
export interface LotteryDriver {
  /** 会員アカウントでログインする。 */
  login(): Promise<void>;
  /** 抽選画面に進み、対象月の枠の表を読める状態にする。 */
  openLottery(target: TargetMonth): Promise<void>;
  /** 画面で選ばれている対象月。読めなければ null。 */
  currentTargetMonth(): Promise<TargetMonth | null>;
  /** 枠の表を読み取る。 */
  readCells(): Promise<LotteryCell[]>;
}

export interface LotteryDeps {
  /** 判定基準の現在時刻。 */
  now: Date;
  /** 手動実行（末日判定を飛ばす）。 */
  force: boolean;
  driver: LotteryDriver;
  /** 吹き出しの配列を 1 回で送る（LINE 等）。 */
  notify: (texts: readonly string[]) => Promise<LinePushResult>;
  reporter: FailureReporter;
  isHoliday: (ymd: string) => boolean;
  /** 通知・記録から伏せる秘密情報（環境変数の値）。 */
  secrets: readonly string[];
}

export type LotterySummary =
  | { status: "skipped" }
  | { status: "notified"; scannedCells: number; candidates: number }
  | { status: "no_candidates"; scannedCells: number }
  | { status: "failed"; stage: LotteryStage };

/** 段階の失敗（理由つき）。 */
class StageError extends Error {
  constructor(
    readonly stage: LotteryStage,
    message: string,
    readonly kind: CrawlFailureKind = "unexpected",
  ) {
    super(message);
  }
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** `fn` の失敗を段階名つきの失敗に包む。 */
async function stage<T>(name: LotteryStage, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof StageError) throw e;
    throw new StageError(name, messageOf(e));
  }
}

function monthText(t: TargetMonth): string {
  return `${t.year}年${t.month}月`;
}

export async function runLottery(deps: LotteryDeps): Promise<LotterySummary> {
  if (!deps.force && !isLastDayOfMonthJst(deps.now)) return { status: "skipped" };

  const target = lotteryTargetMonth(deps.now);
  const last = lastDayOfMonthJst(deps.now);
  const deadline = `${last.month}/${last.day} 中`;

  let texts: string[];
  let summary: LotterySummary;
  try {
    await stage("login", () => deps.driver.login());
    await stage("navigate", () => deps.driver.openLottery(target));
    const shown = await stage("target_month", () => deps.driver.currentTargetMonth());
    if (!shown || shown.year !== target.year || shown.month !== target.month) {
      throw new StageError(
        "target_month",
        `画面の対象月（${shown ? monthText(shown) : "読み取れず"}）が計算（${monthText(target)}）と一致しません`,
      );
    }
    const cells = await stage("parse", () => deps.driver.readCells());
    if (cells.length === 0) {
      throw new StageError(
        "parse",
        "抽選の枠を 1 件も読み取れませんでした（画面が変わった疑い）",
        "parse_empty",
      );
    }

    const ranked = rankLotteryCandidates(
      filterLotteryCandidates(cells, deps.isHoliday),
      deps.isHoliday,
    );
    if (ranked.length === 0) {
      texts = [formatNoCandidatesMessage({ target, deadline, scannedCells: cells.length })];
      summary = { status: "no_candidates", scannedCells: cells.length };
    } else {
      texts = formatLotteryMessages({
        target,
        deadline,
        ranked,
        recommended: pickRecommendations(ranked),
        isHoliday: deps.isHoliday,
        reply: null, // 5.4 で候補の保存と結線する
      });
      summary = { status: "notified", scannedCells: cells.length, candidates: ranked.length };
    }
  } catch (e) {
    const err = e instanceof StageError ? e : new StageError("navigate", messageOf(e));
    const reason = redactSecrets(err.message, deps.secrets);
    reportCrawlFailure(deps.reporter, err.kind, reason, { stage: err.stage, feature: "lottery" });
    // 失敗の通知自体が届かなくても、reporter とジョブの失敗で気づける。
    await deps.notify([
      formatFailureMessage({ stage: err.stage, reason, secrets: deps.secrets }),
    ]);
    return { status: "failed", stage: err.stage };
  }

  const res = await deps.notify(texts);
  if (!res.ok) {
    reportCrawlFailure(
      deps.reporter,
      "http_error",
      `LINE push 失敗: ${res.status} ${redactSecrets(res.error, deps.secrets)}`,
      { stage: "notify", feature: "lottery" },
    );
    return { status: "failed", stage: "notify" };
  }
  return summary;
}
