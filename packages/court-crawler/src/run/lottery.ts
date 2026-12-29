/**
 * 体育館抽選の候補づくりのオーケストレーション（#398・#399・施設の画面操作と DB は注入）。
 *
 * notify（前日・末日の 20:05）: 日付の判定 → 回の状態の確認 → ログイン → 抽選画面へ移動 →
 *   対象月の確認 → 読み取り → 絞り込み → 並べ替え → おすすめ → 候補の保存 → LINE 送信。
 *   末日は回が返信待ちのときだけ送り直す。返信済みの回に手動で送ろうとしたら申込状況を送る。
 * remind（末日の 22:35）: 回の状態だけを見て、未返信なら再通知・申込が終わっていなければその旨。
 *
 * 失敗は段階ごとに捕まえ、段階名つきで LINE と reporter（Sentry）に送る（黙って失敗しない）。
 * 候補の保存の失敗では通知を止めない（返信での申込が使えない旨を書いて送る）。
 * 本機能は申込を行わない（driver に申込を確定する操作を持たせない。申込は lottery-apply.ts）。
 */
import { reportCrawlFailure, type CrawlFailureKind, type FailureReporter } from "../core/failure.js";
import { filterLotteryCandidates, type LotteryCell } from "../lottery/filter.js";
import { rankLotteryCandidates } from "../lottery/rank.js";
import { pickRecommendations } from "../lottery/pick.js";
import {
  lastDayOfMonthJst,
  lotteryReplyDeadline,
  lotteryRunKind,
  lotteryTargetMonth,
} from "../lottery/schedule.js";
import {
  formatFailureMessage,
  formatLotteryMessages,
  formatNoCandidatesMessage,
  formatReminderMessage,
  formatRoundStatusMessage,
  formatUnfinishedMessage,
  redactSecrets,
  type TargetMonth,
} from "../lottery/format.js";
import type { LotteryStore, RoundWithCandidates } from "../store/lottery-store.js";
import type { LotteryStage, SlotView } from "../lottery/types.js";
import { activeApplicationsIn } from "../lottery/applied.js";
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
  /** 抽選の申込一覧を読む（通知の「いまの申込」用。抽選画面へ移る前に呼ぶ）。 */
  readAppliedSlots(): Promise<SlotView[]>;
}

export interface LotteryDeps {
  /** 判定基準の現在時刻。 */
  now: Date;
  /** 手動実行（日付の判定を飛ばす）。 */
  force: boolean;
  /** notify: 候補の一覧を送る（前日・末日）/ remind: 再通知（末日の夜遅く）。 */
  mode: "notify" | "remind";
  /** 抽選の状態（回と候補）。 */
  store: LotteryStore;
  driver: LotteryDriver;
  /** 吹き出しの配列を 1 回で送る（LINE 等）。 */
  notify: (texts: readonly string[]) => Promise<LinePushResult>;
  reporter: FailureReporter;
  isHoliday: (ymd: string) => boolean;
  /** 抽選サイトが動いている時間帯か（停止時間帯は候補の洗い出しをしない・#421）。 */
  isSiteOpen: (now: Date) => boolean;
  /** 通知・記録から伏せる秘密情報（環境変数の値）。 */
  secrets: readonly string[];
}

export type LotterySummary =
  | { status: "skipped" }
  /** `stored` は候補を保存できたか（false なら返信での申込は使えない）。 */
  | { status: "notified"; scannedCells: number; candidates: number; stored: boolean }
  | { status: "no_candidates"; scannedCells: number }
  /** 返信済みの回に手動で一覧を送ろうとしたので、申込状況を送った。 */
  | { status: "status_sent" }
  | { status: "reminded" }
  | { status: "unfinished_sent" }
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

/** 失敗を段階名つきで reporter と LINE に送る（LINE が届かなくても reporter とジョブの失敗で気づける）。 */
async function reportStageFailure(deps: LotteryDeps, e: unknown): Promise<LotterySummary> {
  const err = e instanceof StageError ? e : new StageError("navigate", messageOf(e));
  const reason = redactSecrets(err.message, deps.secrets);
  reportCrawlFailure(deps.reporter, err.kind, reason, { stage: err.stage, feature: "lottery" });
  await deps.notify([formatFailureMessage({ stage: err.stage, reason, secrets: deps.secrets })]);
  return { status: "failed", stage: err.stage };
}

/** 送信して、失敗なら reporter に記録して失敗にする。 */
async function send(
  deps: LotteryDeps,
  texts: readonly string[],
  summary: LotterySummary,
): Promise<LotterySummary> {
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

/** 候補の保存の失敗など、通知は止めずに記録だけする失敗。 */
function reportStoreFailure(deps: LotteryDeps, e: unknown): void {
  reportCrawlFailure(deps.reporter, "unexpected", redactSecrets(messageOf(e), deps.secrets), {
    stage: "store",
    feature: "lottery",
  });
}

/** 返信の期限の表記（`12/31 23:30`）。 */
function replyDeadlineLabel(now: Date): string {
  const last = lastDayOfMonthJst(now);
  return `${last.month}/${last.day} 23:30`;
}

export async function runLottery(deps: LotteryDeps): Promise<LotterySummary> {
  const kind = lotteryRunKind(deps.now);
  if (deps.mode === "remind") {
    if (!deps.force && kind !== "final") return { status: "skipped" };
    return remind(deps);
  }
  if (!deps.force && kind === null) return { status: "skipped" };
  // 定期実行が遅れてサイトの停止時間帯に始まったら、サイトに触らずに終える（再通知はサイトに触らないので止めない）。
  if (!deps.isSiteOpen(deps.now)) return { status: "skipped" };
  return notifyCandidates(deps);
}

async function remind(deps: LotteryDeps): Promise<LotterySummary> {
  const target = lotteryTargetMonth(deps.now);
  let current: RoundWithCandidates | null;
  try {
    current = await stage("store", () => deps.store.getRound(target));
  } catch (e) {
    return reportStageFailure(deps, e);
  }
  if (!current || !current.round.listSentAt) return { status: "skipped" };
  const { round, candidates } = current;

  if (round.status === "pending" && !round.remindedAt) {
    const recommended = candidates.filter((c) => c.recommended);
    if (recommended.length === 0) return { status: "skipped" };
    const text = formatReminderMessage({
      target,
      replyDeadline: replyDeadlineLabel(deps.now),
      recommended,
      isHoliday: deps.isHoliday,
    });
    const summary = await send(deps, [text], { status: "reminded" });
    if (summary.status === "reminded") {
      // 記録に失敗しても再通知は届いている。二重に送らないための印なので、失敗は記録だけする。
      await deps.store.markReminded(round.id, deps.now).catch((e) => reportStoreFailure(deps, e));
    }
    return summary;
  }
  if (
    round.status === "approved" &&
    candidates.some((c) => c.applyStatus === "approved" || c.applyStatus === "applying")
  ) {
    const text = formatUnfinishedMessage({ target, candidates, isHoliday: deps.isHoliday });
    return send(deps, [text], { status: "unfinished_sent" });
  }
  return { status: "skipped" };
}

async function notifyCandidates(deps: LotteryDeps): Promise<LotterySummary> {
  const target = lotteryTargetMonth(deps.now);
  const last = lastDayOfMonthJst(deps.now);
  const deadline = `${last.month}/${last.day} 中`;

  // 回の状態を先に見る。返信済みの回では一覧を送り直さない（番号の意味を変えないため）。
  // 読めなくても通知は止めない（出し忘れを防ぐ通知が本題のため）。保存も失敗する見込みで、
  // そのときは「返信での申込が使えない」文面になる。
  let current: RoundWithCandidates | null = null;
  try {
    current = await deps.store.getRound(target);
  } catch (e) {
    reportStoreFailure(deps, e);
  }
  if (current && current.round.status !== "pending") {
    if (!deps.force) return { status: "skipped" };
    const text = formatRoundStatusMessage({
      target,
      status: current.round.status,
      candidates: current.candidates,
      isHoliday: deps.isHoliday,
    });
    return send(deps, [text], { status: "status_sent" });
  }

  let texts: string[];
  let summary: LotterySummary;
  try {
    await stage("login", () => deps.driver.login());
    // いまの申込（読めなくても通知は止めない。メニューから移るので抽選画面へ入る前に読む）。
    let currentApplications: SlotView[] | null;
    try {
      currentApplications = activeApplicationsIn(await deps.driver.readAppliedSlots(), target);
    } catch {
      currentApplications = null;
    }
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
      const recommended = pickRecommendations(ranked);
      let stored = false;
      try {
        const saved = await deps.store.saveNotifiedList({
          target,
          replyDeadlineAt: lotteryReplyDeadline(deps.now),
          ranked,
          recommended,
          now: deps.now,
        });
        if (saved.status === "kept") {
          // 読んだあとに返信で承認された（まれ）。一覧は送らず、いまの状況を送る。
          const text = formatRoundStatusMessage({
            target,
            status: saved.current.round.status,
            candidates: saved.current.candidates,
            isHoliday: deps.isHoliday,
          });
          return send(deps, [text], { status: "status_sent" });
        }
        stored = true;
      } catch (e) {
        reportStoreFailure(deps, e);
      }
      texts = formatLotteryMessages({
        target,
        deadline,
        ranked,
        recommended,
        isHoliday: deps.isHoliday,
        reply: stored
          ? { deadline: replyDeadlineLabel(deps.now), resent: !!current?.round.listSentAt }
          : null,
        currentApplications,
      });
      summary = { status: "notified", scannedCells: cells.length, candidates: ranked.length, stored };
    }
  } catch (e) {
    return reportStageFailure(deps, e);
  }

  return send(deps, texts, summary);
}
