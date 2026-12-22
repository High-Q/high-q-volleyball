/**
 * 江東区スポーツネット 体育館抽選の候補づくりのエントリポイント（composition root・#398）。
 * GitHub Actions（毎月 28〜31 日 20:05 JST）から `tsx src/run/koto-lottery.ts` で実行する。
 * 末日でなければ何もしない（手動実行は KOTO_LOTTERY_FORCE=1 で日付に関係なく動く）。
 * 秘密は環境変数（GitHub Secrets）から読み、コード・ログ・LINE 本文に出さない。
 * 本機能は申込を行わない（抽選の枠を読んで知らせるだけ）。
 *
 * ローカル確認用: KOTO_LOTTERY_PRINT=1 なら LINE に送らず標準出力に出す
 * （LINE の環境変数は不要）。KOTO_HEADFUL=1 でブラウザを表示できる。
 */
import { appendFileSync } from "node:fs";
import type { Page } from "playwright";
import { runLottery, type LotteryDriver, type LotterySummary } from "./lottery.js";
import { dumpControls, launchContextPage } from "./browser.js";
import { requireEnv } from "./env.js";
import {
  collectLotteryCells,
  currentLotteryMonth,
  login,
  openLotteryGrid,
  type KotoCredentials,
} from "../adapters/koto-sports/index.js";
import { isJapaneseHoliday } from "../adapters/koto-sports/holidays.js";
import { pushLineMessage, type LinePushResult } from "../notify/line.js";
import { createSentryReporter, flushSentry } from "../notify/sentry-reporter.js";
import { effectiveRequestIntervalMs } from "../core/politeness.js";
import type { TargetMonth } from "../lottery/format.js";

/**
 * 抽選画面の操作。ログインと検索条件の指定は空き枠 crawl と共有する。
 * 読み取りだけで、申込を確定する操作は持たない（#399 で別に作る）。
 */
function createKotoLotteryDriver(page: Page, cred: KotoCredentials): LotteryDriver {
  let target: TargetMonth | null = null;
  return {
    login: () => login(page, cred),
    openLottery: async (t) => {
      target = t;
      await openLotteryGrid(page);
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
function writeJobSummary(summary: LotterySummary): void {
  const path = process.env.GITHUB_STEP_SUMMARY;
  if (!path) return;
  const lines = ["### 🏐 体育館抽選の候補", "", `- 結果: \`${summary.status}\``];
  if (summary.status === "notified") {
    lines.push(`- 読み取れた枠: ${summary.scannedCells}`, `- 候補: ${summary.candidates}`);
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
  const secrets = [
    credentials.userId,
    credentials.password,
    lineConfig?.channelToken ?? "",
    lineConfig?.toUserId ?? "",
  ];

  const notify = async (texts: readonly string[]): Promise<LinePushResult> => {
    if (!lineConfig) {
      console.log(texts.join("\n\n──────── 吹き出しの区切り ────────\n\n"));
      return { ok: true, status: 0 };
    }
    return pushLineMessage(lineConfig, texts);
  };

  const { browser, page } = await launchContextPage();
  try {
    const summary = await runLottery({
      now: new Date(),
      force: !!process.env.KOTO_LOTTERY_FORCE,
      driver: createKotoLotteryDriver(page, credentials),
      notify,
      reporter,
      isHoliday: isJapaneseHoliday,
      secrets,
    });
    if (summary.status === "failed") {
      // 失敗時の軽量診断（PII なし想定）: URL と見えている操作要素の名前。
      await dumpControls(page).catch(() => undefined);
      process.exitCode = 1;
    }
    console.log("[court-lottery] summary", summary);
    writeJobSummary(summary);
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
