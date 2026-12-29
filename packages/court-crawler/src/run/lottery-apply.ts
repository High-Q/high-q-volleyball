/**
 * 体育館抽選の申込ジョブのオーケストレーション（#399・施設の画面操作と DB は注入）。
 *
 * LINE の返信でオーナーが承認した候補だけを、抽選に申し込む:
 *   申込の対象を読む → 締切の確認 → ログイン → 申込一覧を読む →
 *   置き換え（対象月の有効な申込のうち、承認した枠にないものを取り消す・design 決定 10）→
 *   終わっていない候補ごとに（申込一覧にあれば申込済み / なければ押さえる → 枠を選んで半面 →
 *   申込内容確認 → 確定 → 申込一覧で確かめる）→ 結果を 1 通にまとめて LINE に送る。
 *
 * 二重申込を防ぐ手立て（design 決定 5）:
 *   1. DB で「承認済み → 申込中」の条件つき更新で押さえる（押さえられなければ扱わない）
 *   2. 確定の前に申込一覧を見る（前回のジョブが確定のあとで止まっていても、ここで片付く）
 *   3. ジョブは空き枠 crawl・候補通知と同じ concurrency グループで直列に動く（workflow 側）
 *
 * dry-run では申込内容確認・取消の確認画面まで進んで止め、確定せず、DB も変えない（design 決定 6）。
 * 公開されるログ・Sentry には枠の中身（日付・施設・時間帯）を出さない（design 決定 8）。
 * 枠の中身と、サイトに断られた理由は LINE にだけ送る。
 */
import { reportCrawlFailure, type FailureReporter } from "../core/failure.js";
import {
  formatApplyFailureMessage,
  formatApplyResultMessage,
  formatSiteClosedMessage,
  redactSecrets,
  type LotteryApplyResult,
  type LotteryCancelResult,
} from "../lottery/format.js";
import { activeApplicationsIn, isActiveApplication, sameApplication } from "../lottery/applied.js";
import type { LotteryApplyStage, LotteryCandidate, SlotView, TimeBand } from "../lottery/types.js";
import type { LinePushResult } from "../notify/line.js";
import type { LotteryStore, StoredCandidate } from "../store/lottery-store.js";

export type { SlotView } from "../lottery/types.js";

/** 抽選の申込の画面操作（施設アダプタが実装する）。 */
export interface LotteryApplyDriver {
  login(): Promise<void>;
  /** 抽選の申込一覧を読む。 */
  readAppliedSlots(): Promise<SlotView[]>;
  /**
   * 抽選申込状況を開いて目的の枠を選び、半面を選んで、申込内容確認まで進める。
   * 選んだセルの応募数・枠数を返す（読めなければ null）。
   */
  prepare(candidate: LotteryCandidate): Promise<{ applicants: number; capacity: number } | null>;
  /** 申込内容確認の表を読む。 */
  readConfirmation(): Promise<SlotView[]>;
  /** 申込を確定する。 */
  submit(): Promise<void>;
  /** 申込一覧で、その行の「取消」から取消の確認画面まで進め、確認画面の表を返す。 */
  prepareCancel(row: SlotView): Promise<SlotView[]>;
  /** 取消を確定する。 */
  confirmCancel(): Promise<void>;
}

export interface LotteryApplyDeps {
  /** 現在時刻（確定の直前にも締切を見るので関数で渡す）。 */
  now: () => Date;
  dryRun: boolean;
  store: LotteryStore;
  driver: LotteryApplyDriver;
  notify: (texts: readonly string[]) => Promise<LinePushResult>;
  reporter: FailureReporter;
  isHoliday: (ymd: string) => boolean;
  /** 抽選サイトが動いている時間帯か（停止時間帯は申し込まずに知らせる・#421）。 */
  isSiteOpen: (now: Date) => boolean;
  /** 通知・記録から伏せる秘密情報（環境変数の値）。 */
  secrets: readonly string[];
}

/** 結果の集計（job summary に出す。枠の中身は持たない）。 */
export type LotteryApplySummary =
  | { status: "nothing" }
  | {
      status: "done";
      dryRun: boolean;
      applied: number;
      failed: number;
      unverified: number;
      /** 置き換えで取り消した申込の数。 */
      cancelled: number;
    }
  /** サイトの停止時間帯のため申し込まなかった（候補は承認済みのまま。失敗ではない）。 */
  | { status: "site_closed" }
  | { status: "failed"; stage: LotteryApplyStage };

/** 申込の締切は、返信の期限（末日 23:30）の 30 分後（末日 24:00）。 */
const APPLY_DEADLINE_AFTER_REPLY_MS = 30 * 60 * 1000;

const BAND_BY_START: Record<string, TimeBand> = {
  "09:00": "morning",
  "13:00": "afternoon",
  "18:00": "night",
};

function compact(s: string): string {
  return s.replace(/[\s　]+/g, "");
}

/**
 * 画面の 1 行が候補と同じ枠か。日付は月/日（年があれば年も）、時間は開始時刻の時間帯、
 * 室場名は施設名と室場名を含むかで見る。`requireHalf` なら「半面」も含むこと。
 */
export function sameSlot(
  c: Pick<LotteryCandidate, "facilityName" | "roomName" | "slotDate" | "timeBand">,
  v: SlotView,
  opts: { requireHalf?: boolean } = {},
): boolean {
  const m = /(?:(\d{4})\s*[/年-]\s*)?(\d{1,2})\s*[/月-]\s*(\d{1,2})/.exec(v.monthDay);
  if (!m) return false;
  const [y, mo, d] = c.slotDate.split("-").map(Number);
  if (m[1] && Number(m[1]) !== y) return false;
  if (Number(m[2]) !== mo || Number(m[3]) !== d) return false;

  const start = /(\d{1,2}):(\d{2})/.exec(v.time);
  if (!start) return false;
  const band = BAND_BY_START[`${(start[1] ?? "").padStart(2, "0")}:${start[2]}`];
  if (band !== c.timeBand) return false;

  const room = compact(v.roomText);
  if (!room.includes(compact(c.facilityName)) || !room.includes(compact(c.roomName))) return false;
  return !opts.requireHalf || room.includes("半面");
}

/** 申込一覧に、候補と同じ枠の有効な申込があるか。 */
function appliedIn(c: LotteryCandidate, list: readonly SlotView[]): boolean {
  return list.some((v) => isActiveApplication(v) && sameSlot(c, v));
}

class StageError extends Error {
  constructor(
    readonly stage: LotteryApplyStage,
    message: string,
  ) {
    super(message);
  }
}

/** 例外の理由（1 行目だけ。Playwright の「Call log:」以降の長い呼び出しログは LINE に出さない）。 */
function messageOf(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  return text.split("\n")[0]?.trim() || text;
}

async function stage<T>(name: LotteryApplyStage, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof StageError) throw e;
    throw new StageError(name, messageOf(e));
  }
}

/**
 * Sentry に送る。枠の中身やサイトの文言（日付を含みうる）は入れず、段階と件数だけにする。
 * 理由の全文は LINE にだけ送る。
 */
function reportApplyFailure(deps: LotteryApplyDeps, stageName: LotteryApplyStage, what: string): void {
  reportCrawlFailure(deps.reporter, stageName === "notify" ? "http_error" : "unexpected", what, {
    stage: stageName,
    feature: "lottery_apply",
  });
}

/** DB の書き込み。失敗しても申込の流れは止めず、記録だけする（結果は LINE で届く）。 */
async function write(deps: LotteryApplyDeps, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    reportApplyFailure(deps, "store", `申込状況の記録に失敗: ${redactSecrets(messageOf(e), deps.secrets)}`);
  }
}

export async function runLotteryApply(deps: LotteryApplyDeps): Promise<LotteryApplySummary> {
  let targets;
  try {
    targets = await deps.store.listApplyTargets();
  } catch (e) {
    const reason = redactSecrets(messageOf(e), deps.secrets);
    reportApplyFailure(deps, "store", `申込の対象の読み取りに失敗: ${reason}`);
    await deps.notify([formatApplyFailureMessage({ stage: "store", reason, secrets: deps.secrets })]);
    return { status: "failed", stage: "store" };
  }
  if (!targets) return { status: "nothing" };
  const { round } = targets;
  // 申し込むのは終わっていない候補。残すのは承認した枠すべて（申込済み・失敗も含む）。
  const candidates = targets.candidates.filter(
    (c) => c.applyStatus === "approved" || c.applyStatus === "applying",
  );
  const approvedSet = targets.candidates.filter((c) => c.applyStatus !== "notified");
  if (candidates.length === 0) return { status: "nothing" };
  const deadline = round.replyDeadlineAt.getTime() + APPLY_DEADLINE_AFTER_REPLY_MS;
  const pastDeadline = () => deps.now().getTime() >= deadline;

  const results: LotteryApplyResult[] = [];
  if (pastDeadline()) {
    for (const c of candidates) {
      const reason = "抽選の締切（末日 24:00）を過ぎていたため申し込めませんでした";
      if (!deps.dryRun) await write(deps, () => deps.store.markFailed(c.id, reason));
      results.push({ candidate: c, outcome: { kind: "failed", stage: "confirm", reason } });
    }
    return finish(deps, round.target, results, []);
  }

  // オーナーが夜中に返信すると、サイトの停止時間帯に動く。承認は残し、返信し直せば申し込めると知らせる。
  if (!deps.isSiteOpen(deps.now())) {
    const res = await deps.notify([formatSiteClosedMessage({ target: round.target })]);
    if (!res.ok) {
      reportApplyFailure(deps, "notify", `LINE push 失敗: ${res.status}`);
      return { status: "failed", stage: "notify" };
    }
    return { status: "site_closed" };
  }

  let applied: SlotView[];
  try {
    await stage("login", () => deps.driver.login());
    applied = await stage("navigate", () => deps.driver.readAppliedSlots());
  } catch (e) {
    // 候補は承認済みのまま残す（オーナーが返信すれば申込ジョブが動き直す）。
    const err = e instanceof StageError ? e : new StageError("navigate", messageOf(e));
    const reason = redactSecrets(err.message, deps.secrets);
    reportApplyFailure(deps, err.stage, `申込ジョブの失敗: ${reason}`);
    await deps.notify([formatApplyFailureMessage({ stage: err.stage, reason, secrets: deps.secrets })]);
    return { status: "failed", stage: err.stage };
  }

  // 置き換え: 上限 2 件のため、申し込む前に承認にない申込を取り消す。
  const cancellations: LotteryCancelResult[] = [];
  const toCancel = activeApplicationsIn(applied, round.target).filter(
    (v) => !approvedSet.some((c) => sameSlot(c, v)),
  );
  for (const row of toCancel) {
    const res = await cancelOne(deps, row, pastDeadline);
    cancellations.push(res.result);
    if (res.list) applied = res.list;
  }

  for (const c of candidates) {
    results.push(await applyOne(deps, c, applied, pastDeadline));
  }
  return finish(deps, round.target, results, cancellations);
}

/** 置き換えで申込 1 件を取り消す。取り消したあとに読んだ申込一覧も返す。 */
async function cancelOne(
  deps: LotteryApplyDeps,
  row: SlotView,
  pastDeadline: () => boolean,
): Promise<{ result: LotteryCancelResult; list?: SlotView[] }> {
  let confirmed = false;
  try {
    if (pastDeadline()) throw new StageError("cancel", "抽選の締切（末日 24:00）を過ぎたため取り消しませんでした");
    const shown = await stage("cancel", () => deps.driver.prepareCancel(row));
    if (shown.length !== 1 || !sameApplication(row, shown[0]!)) {
      throw new StageError("cancel", "取消の確認画面に出た申込が、取り消す申込と一致しませんでした");
    }
    if (deps.dryRun) return { result: { row, outcome: { kind: "cancel_dry_run" } } };
    await stage("cancel", () => deps.driver.confirmCancel());
    confirmed = true;
    const after = await stage("verify", () => deps.driver.readAppliedSlots());
    if (after.some((v) => isActiveApplication(v) && sameApplication(row, v))) {
      reportApplyFailure(deps, "verify", "取消のあと申込一覧に申込が残っている（1 件）");
      return { result: { row, outcome: { kind: "cancel_unverified" } }, list: after };
    }
    return { result: { row, outcome: { kind: "cancelled" } }, list: after };
  } catch (e) {
    const err = e instanceof StageError ? e : new StageError("cancel", messageOf(e));
    if (confirmed) {
      reportApplyFailure(deps, err.stage, "取消のあとの確認に失敗（1 件）");
      return { result: { row, outcome: { kind: "cancel_unverified" } } };
    }
    reportApplyFailure(deps, err.stage, `取消の失敗（1 件・段階 ${err.stage}）`);
    const reason = redactSecrets(err.message, deps.secrets);
    return { result: { row, outcome: { kind: "cancel_failed", stage: err.stage, reason } } };
  }
}

async function applyOne(
  deps: LotteryApplyDeps,
  c: StoredCandidate,
  appliedBefore: readonly SlotView[],
  pastDeadline: () => boolean,
): Promise<LotteryApplyResult> {
  if (appliedIn(c, appliedBefore)) {
    if (!deps.dryRun) await write(deps, () => deps.store.markApplied(c.id, deps.now()));
    return { candidate: c, outcome: { kind: "already_applied" } };
  }
  // 申込中のまま残った候補（前回のジョブが途中で止まった）は、申込一覧に無いので申し込み直す。
  // ジョブは直列に動くため、この時点で他のジョブが扱っていることはない。
  if (!deps.dryRun && c.applyStatus === "approved") {
    let claimed: boolean;
    try {
      claimed = await deps.store.claim(c.id);
    } catch (e) {
      const reason = `申込状況の記録に失敗: ${redactSecrets(messageOf(e), deps.secrets)}`;
      reportApplyFailure(deps, "store", reason);
      return { candidate: c, outcome: { kind: "failed", stage: "store", reason } };
    }
    if (!claimed) return { candidate: c, outcome: { kind: "skipped" } };
  }

  let counts: LotteryApplyResult["counts"];
  let submitted = false;
  try {
    counts = (await stage("select", () => deps.driver.prepare(c))) ?? undefined;
    const shown = await stage("confirm", () => deps.driver.readConfirmation());
    if (shown.length !== 1 || !sameSlot(c, shown[0]!, { requireHalf: true })) {
      throw new StageError("confirm", "申込内容確認に出た枠が、選んだ枠（半面）と一致しませんでした");
    }
    if (deps.dryRun) return { candidate: c, outcome: { kind: "dry_run" }, counts };
    if (pastDeadline()) {
      throw new StageError("confirm", "確定の直前に抽選の締切（末日 24:00）を過ぎました");
    }
    await stage("confirm", () => deps.driver.submit());
    submitted = true;
    const after = await stage("verify", () => deps.driver.readAppliedSlots());
    if (!appliedIn(c, after)) {
      reportApplyFailure(deps, "verify", "確定のあと申込一覧に枠が見つからない（1 件）");
      return { candidate: c, outcome: { kind: "unverified" }, counts };
    }
    await write(deps, () => deps.store.markApplied(c.id, deps.now()));
    return { candidate: c, outcome: { kind: "applied" }, counts };
  } catch (e) {
    const err = e instanceof StageError ? e : new StageError("select", messageOf(e));
    const reason = redactSecrets(err.message, deps.secrets);
    if (submitted) {
      // 確定は押した。申込できたか分からないので、申込中のまま残す（次のジョブが申込一覧で片付ける）。
      reportApplyFailure(deps, err.stage, "確定のあとの確認に失敗（1 件）");
      return { candidate: c, outcome: { kind: "unverified" }, counts };
    }
    reportApplyFailure(deps, err.stage, `申込の失敗（1 件・段階 ${err.stage}）`);
    if (!deps.dryRun) await write(deps, () => deps.store.markFailed(c.id, reason));
    return { candidate: c, outcome: { kind: "failed", stage: err.stage, reason }, counts };
  }
}

async function finish(
  deps: LotteryApplyDeps,
  target: { year: number; month: number },
  results: readonly LotteryApplyResult[],
  cancellations: readonly LotteryCancelResult[],
): Promise<LotteryApplySummary> {
  const count = (kinds: string[]) => results.filter((r) => kinds.includes(r.outcome.kind)).length;
  const summary: LotteryApplySummary = {
    status: "done",
    dryRun: deps.dryRun,
    applied: count(["applied", "already_applied"]),
    failed: count(["failed"]),
    unverified: count(["unverified"]),
    cancelled: cancellations.filter((c) => c.outcome.kind === "cancelled").length,
  };
  const text = formatApplyResultMessage({
    target,
    results,
    cancellations,
    dryRun: deps.dryRun,
    isHoliday: deps.isHoliday,
    secrets: deps.secrets,
  });
  const res = await deps.notify([text]);
  if (!res.ok) {
    reportApplyFailure(deps, "notify", `LINE push 失敗: ${res.status}`);
    return { status: "failed", stage: "notify" };
  }
  return summary;
}
