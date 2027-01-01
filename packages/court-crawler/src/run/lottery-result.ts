/**
 * 当選確認のお知らせのオーケストレーション（#400・画面の操作・LINE・Sentry は注入）。
 *
 * 日付の判定（初日・前日・何もしない）→ 停止時間帯の確認 → ログイン → 結果の画面へ移動 →
 * 結果の読み取り → 対象月に絞る → 初日は必ず送る／前日は未申請の当選か読めない行があるときだけ送る。
 *
 * 読み取りに失敗したら、黙らずに期限と失敗した段階を LINE で送り、Sentry に記録する（design 決定 2）。
 * Sentry に送る理由と戻り値の集計には、枠の日付・施設を入れない（public なログに出るため・決定 7）。
 * ⚠️ サイトでは結果を読むだけ。driver に利用申請・辞退・取消の操作を持たせない（決定 6）。
 */
import { reportCrawlFailure, type FailureReporter } from "../core/failure.js";
import {
  lotteryResultDeadline,
  lotteryResultRunKind,
  lotteryResultTargetMonth,
} from "../lottery/schedule.js";
import {
  formatResultEveMessage,
  formatResultFailureMessage,
  formatResultFirstMessage,
  redactSecrets,
} from "../lottery/format.js";
import { classifyResultStatus, needsEveReminder, resultRowsIn } from "../lottery/result.js";
import type {
  LotteryResultRow,
  LotteryResultStage,
  LotteryResultStatus,
  SlotView,
} from "../lottery/types.js";
import type { LinePushResult } from "../notify/line.js";

/** 結果の画面の操作（施設アダプタが実装する）。読むだけで、申請・辞退・取消は行わない。 */
export interface LotteryResultDriver {
  /** 会員アカウントでログインする。 */
  login(): Promise<void>;
  /** 結果の画面へ移る（メニューのリンクだけで移る）。 */
  openResults(): Promise<void>;
  /** 結果の表を読む。表が見つからなければ例外（0 件なら空の配列）。 */
  readResults(): Promise<SlotView[]>;
}

export interface LotteryResultDeps {
  /** 判定基準の現在時刻。 */
  now: Date;
  /** 手動実行（日付の判定を飛ばし、初日と同じ内容を作る）。 */
  force: boolean;
  driver: LotteryResultDriver;
  /** 吹き出しの配列を 1 回で送る（LINE 等）。 */
  notify: (texts: readonly string[]) => Promise<LinePushResult>;
  reporter: FailureReporter;
  /** 抽選サイトが動いている時間帯か（停止時間帯はアクセスしない・#421）。 */
  isSiteOpen: (now: Date) => boolean;
  /** 画面の状態の表記 → 状態（既定は spike で見た表記の対応表）。 */
  classify?: (text: string) => LotteryResultStatus;
  /** 通知・記録から伏せる秘密情報（環境変数の値）。 */
  secrets: readonly string[];
}

type ResultKind = "first" | "eve";

interface ResultCounts {
  wonPending: number;
  wonRequested: number;
  lost: number;
  unknown: number;
}

export type LotteryResultSummary =
  | { status: "skipped" }
  /** 送った（件数だけ。枠の中身は入れない）。 */
  | ({ status: "sent"; kind: ResultKind } & ResultCounts)
  /** 前日で、未申請の当選も読めない行もないので送らなかった。 */
  | ({ status: "not_needed"; kind: "eve" } & ResultCounts)
  | { status: "failed"; kind: ResultKind; stage: LotteryResultStage };

class StageError extends Error {
  constructor(
    readonly stage: LotteryResultStage,
    message: string,
  ) {
    super(message);
  }
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

async function stage<T>(name: LotteryResultStage, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    throw new StageError(name, messageOf(e));
  }
}

function countRows(rows: readonly LotteryResultRow[]): ResultCounts {
  const n = (s: LotteryResultStatus) => rows.filter((r) => r.result === s).length;
  return { wonPending: n("won_pending"), wonRequested: n("won_requested"), lost: n("lost"), unknown: n("unknown") };
}

function reportNotifyFailure(deps: LotteryResultDeps, res: Extract<LinePushResult, { ok: false }>): void {
  reportCrawlFailure(
    deps.reporter,
    "http_error",
    `LINE push 失敗: ${res.status} ${redactSecrets(res.error, deps.secrets)}`,
    { stage: "notify", feature: "lottery_result" },
  );
}

export async function runLotteryResult(deps: LotteryResultDeps): Promise<LotteryResultSummary> {
  const kind: ResultKind | null = deps.force ? "first" : lotteryResultRunKind(deps.now);
  if (kind === null) return { status: "skipped" };
  // 停止時間帯に始まったら、サイトにアクセスせず、失敗でもないので記録もしない（#421 と同じ扱い）。
  if (!deps.isSiteOpen(deps.now)) return { status: "skipped" };

  const target = lotteryResultTargetMonth(deps.now);
  const deadline = lotteryResultDeadline(deps.now);
  const classify = deps.classify ?? classifyResultStatus;

  let rows: LotteryResultRow[];
  try {
    await stage("login", () => deps.driver.login());
    await stage("navigate", () => deps.driver.openResults());
    const raw = await stage("parse", () => deps.driver.readResults());
    rows = resultRowsIn(
      raw.map((v) => ({ ...v, status: v.status ?? "", result: classify(v.status ?? "") })),
      target,
    );
  } catch (e) {
    const err = e instanceof StageError ? e : new StageError("parse", messageOf(e));
    const reason = redactSecrets(err.message, deps.secrets);
    reportCrawlFailure(deps.reporter, "unexpected", reason, { stage: err.stage, feature: "lottery_result" });
    const res = await deps.notify([
      formatResultFailureMessage({ kind, target, deadline, stage: err.stage, reason, secrets: deps.secrets }),
    ]);
    if (!res.ok) reportNotifyFailure(deps, res);
    return { status: "failed", kind, stage: err.stage };
  }

  const counts = countRows(rows);
  if (kind === "eve" && !needsEveReminder(rows)) return { status: "not_needed", kind, ...counts };

  const text =
    kind === "first"
      ? formatResultFirstMessage({ target, deadline, rows })
      : formatResultEveMessage({ target, deadline, rows });
  const res = await deps.notify([text]);
  if (!res.ok) {
    reportNotifyFailure(deps, res);
    return { status: "failed", kind, stage: "notify" };
  }
  return { status: "sent", kind, ...counts };
}
