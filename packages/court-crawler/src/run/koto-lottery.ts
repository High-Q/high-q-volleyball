/**
 * 江東区スポーツネット 体育館抽選の候補づくりのエントリポイント（composition root・#398）。
 * pg_cron の定時実行（27〜31 日の 20:05 JST・28〜31 日の 22:35 JST）が起動する GitHub Actions から
 * `tsx src/run/koto-lottery.ts` で実行する（#422）。定時実行では前日・末日でなければ何もしない
 * （手動実行は KOTO_LOTTERY_FORCE=1 で日付に関係なく動く）。
 * 秘密は環境変数（GitHub Secrets）から読み、コード・ログ・LINE 本文に出さない。
 * 本機能は申込を行わない（抽選の枠を読んで知らせるだけ）。
 *
 * 動き方: KOTO_LOTTERY_MODE=notify（既定・前日と末日の 20:05）/ remind（末日の 22:35・再通知・#399）。
 * 抽選の状態（回と候補）は KOTO_SUPABASE_URL / KOTO_SUPABASE_SERVICE_ROLE_KEY の DB に保存する。
 *
 * ローカル確認用: KOTO_LOTTERY_PRINT=1 なら LINE に送らず標準出力に出し、DB にも書かない
 * （LINE と DB の環境変数は不要。DB の環境変数があれば読むだけ使う）。KOTO_HEADFUL=1 でブラウザを表示できる。
 */
import { appendFileSync } from "node:fs";
import type { Page } from "playwright";
import { runLottery, type LotteryDriver, type LotterySummary } from "./lottery.js";
import { dumpControls, launchContextPage } from "./browser.js";
import { requireEnv } from "./env.js";
import {
  collectLotteryCells,
  currentLotteryMonth,
  isKotoSiteOpen,
  login,
  openLotteryGrid,
  readLotteryAppliedSlots,
  viaLotteryMenu,
  type KotoCredentials,
} from "../adapters/koto-sports/index.js";
import { isJapaneseHoliday } from "../adapters/koto-sports/holidays.js";
import { pushLineMessage, type LinePushResult } from "../notify/line.js";
import { createSentryReporter, flushSentry } from "../notify/sentry-reporter.js";
import { effectiveRequestIntervalMs } from "../core/politeness.js";
import { maskCurrentApplications, type TargetMonth } from "../lottery/format.js";
import { createSupabaseLotteryStore, type LotteryStore } from "../store/lottery-store.js";

/** DB に書かない店（KOTO_LOTTERY_PRINT のとき）。読み取りは `base` があれば使う。 */
function readOnlyStore(base: LotteryStore | null): LotteryStore {
  return {
    getRound: async (target) => (base ? base.getRound(target) : null),
    saveNotifiedList: async (input) => {
      const current = base ? await base.getRound(input.target) : null;
      return current && current.round.status !== "pending"
        ? { status: "kept", current }
        : { status: "saved" };
    },
    markReminded: async () => undefined,
    listApplyTargets: async () => (base ? base.listApplyTargets() : null),
    claim: async () => false,
    markApplied: async () => undefined,
    markFailed: async () => undefined,
  };
}

/**
 * 抽選画面の操作。ログインと検索条件の指定は空き枠 crawl と共有する。
 * 読み取りだけで、申込を確定する操作は持たない（#399 で別に作る）。
 */
function createKotoLotteryDriver(page: Page, cred: KotoCredentials): LotteryDriver {
  let target: TargetMonth | null = null;
  return {
    login: () => login(page, cred),
    readAppliedSlots: () =>
      readLotteryAppliedSlots(page, { stepDelayMs: effectiveRequestIntervalMs() }),
    openLottery: async (t) => {
      target = t;
      // 申込一覧（いまの申込）を読んだあとにメニューから移るので、離脱の確認ダイアログに備える。
      await viaLotteryMenu(page, () => openLotteryGrid(page));
    },
    currentTargetMonth: () => currentLotteryMonth(page),
    readCells: async () => {
      if (!target) throw new Error("対象月が決まる前に読み取りが呼ばれました");
      return collectLotteryCells(page, {
        target,
        stepDelayMs: effectiveRequestIntervalMs(),
      });
    },
  };
}

/** 結果を GitHub Actions の job summary に出す（ローカルでは何もしない）。 */
function writeJobSummary(mode: string, summary: LotterySummary): void {
  const path = process.env.GITHUB_STEP_SUMMARY;
  if (!path) return;
  const lines = [
    "### 🏐 体育館抽選の候補",
    "",
    `- 動き方: \`${mode}\``,
    `- 結果: \`${summary.status}\``,
  ];
  if (summary.status === "notified") {
    lines.push(
      `- 読み取れた枠: ${summary.scannedCells}`,
      `- 候補: ${summary.candidates}`,
      `- 候補の保存: ${summary.stored ? "OK" : "失敗（返信での申込は使えない）"}`,
    );
  } else if (summary.status === "no_candidates") {
    lines.push(`- 読み取れた枠: ${summary.scannedCells}`, "- 候補: 0");
  } else if (summary.status === "failed") {
    lines.push(`- 失敗した段階: \`${summary.stage}\``);
  }
  appendFileSync(path, lines.join("\n") + "\n");
}

async function main(): Promise<void> {
  const reporter = createSentryReporter(process.env.KOTO_SENTRY_DSN);
  const printOnly = !!process.env.KOTO_LOTTERY_PRINT;
  const mode = process.env.KOTO_LOTTERY_MODE === "remind" ? "remind" : "notify";

  const credentials = {
    userId: requireEnv("KOTO_USER_ID"),
    password: requireEnv("KOTO_PASSWORD"),
  };
  const lineConfig = printOnly
    ? null
    : {
        channelToken: requireEnv("KOTO_LINE_CHANNEL_TOKEN"),
        toUserId: requireEnv("KOTO_LINE_TO_USER_ID"),
      };
  const supabaseUrl = printOnly ? process.env.KOTO_SUPABASE_URL : requireEnv("KOTO_SUPABASE_URL");
  const supabaseKey = printOnly
    ? process.env.KOTO_SUPABASE_SERVICE_ROLE_KEY
    : requireEnv("KOTO_SUPABASE_SERVICE_ROLE_KEY");
  const realStore =
    supabaseUrl && supabaseKey ? createSupabaseLotteryStore(supabaseUrl, supabaseKey) : null;
  const store = printOnly || !realStore ? readOnlyStore(realStore) : realStore;
  const secrets = [
    credentials.userId,
    credentials.password,
    lineConfig?.channelToken ?? "",
    lineConfig?.toUserId ?? "",
    supabaseKey ?? "",
  ];

  const notify = async (texts: readonly string[]): Promise<LinePushResult> => {
    if (!lineConfig) {
      // public なログに出すので、オーナーの申込（いまの申込の行）は伏せる。
      console.log(texts.map(maskCurrentApplications).join("\n\n──────── 吹き出しの区切り ────────\n\n"));
      return { ok: true, status: 0 };
    }
    return pushLineMessage(lineConfig, texts);
  };

  const { browser, page } = await launchContextPage();
  try {
    const summary = await runLottery({
      now: new Date(),
      force: !!process.env.KOTO_LOTTERY_FORCE,
      mode,
      store,
      driver: createKotoLotteryDriver(page, credentials),
      notify,
      reporter,
      isHoliday: isJapaneseHoliday,
      isSiteOpen: isKotoSiteOpen,
      secrets,
    });
    if (summary.status === "notified" && !summary.stored) {
      // 通知は届いているが返信での申込が使えない。気づけるようジョブは失敗にする。
      process.exitCode = 1;
    }
    if (summary.status === "failed") {
      // 失敗時の軽量診断（PII なし想定）: URL と見えている操作要素の名前。
      await dumpControls(page).catch(() => undefined);
      process.exitCode = 1;
    }
    console.log("[court-lottery] summary", summary);
    writeJobSummary(mode, summary);
  } finally {
    await browser.close();
    await flushSentry();
  }
}

main().catch(async (e) => {
  console.error("[court-lottery] fatal", e);
  process.exitCode = 1;
  await flushSentry();
});
