/**
 * 江東区スポーツネット 体育館抽選の申込ジョブのエントリポイント（composition root・#399）。
 * GitHub Actions（court-lottery-apply-koto.yml）を、LINE 返信の窓口（Edge Function）が
 * workflow_dispatch で起動する。DB の「承認済みで未申込」の候補だけを申し込む。
 * 秘密は環境変数（GitHub Secrets）から読み、コード・ログ・LINE 本文に出さない。
 *
 * 環境変数: KOTO_LOTTERY_APPLY_DRY_RUN=1 で dry-run（申込内容確認まで進んで止め、確定しない・
 * DB を変えない）。KOTO_HEADFUL=1 でブラウザを表示できる。
 *
 * ⚠️ この repo は public。ログと job summary には件数と成否・失敗した段階だけを出し、
 * 申し込んだ枠（日付・施設・時間帯）や画面の URL を出さない（design 決定 8）。
 */
import { appendFileSync } from "node:fs";
import type { Page } from "playwright";
import { runLotteryApply, type LotteryApplySummary } from "./lottery-apply.js";
import { launchContextPage } from "./browser.js";
import { requireEnv } from "./env.js";
import { createKotoLotteryApplyDriver, isKotoSiteOpen } from "../adapters/koto-sports/index.js";
import { isJapaneseHoliday } from "../adapters/koto-sports/holidays.js";
import { pushLineMessage } from "../notify/line.js";
import { createSentryReporter, flushSentry } from "../notify/sentry-reporter.js";
import { effectiveRequestIntervalMs } from "../core/politeness.js";
import { createSupabaseLotteryStore } from "../store/lottery-store.js";

/** 結果を GitHub Actions の job summary に出す（件数と成否だけ。ローカルでは何もしない）。 */
function writeJobSummary(summary: LotteryApplySummary): void {
  const path = process.env.GITHUB_STEP_SUMMARY;
  if (!path) return;
  const lines = ["### 🏐 体育館抽選の申込", "", `- 結果: \`${summary.status}\``];
  if (summary.status === "done") {
    lines.push(
      `- dry-run: ${summary.dryRun ? "はい（確定していない）" : "いいえ"}`,
      `- 申込済み: ${summary.applied} 件`,
      `- 失敗: ${summary.failed} 件`,
      `- 確認できず: ${summary.unverified} 件`,
    );
  } else if (summary.status === "site_closed") {
    lines.push("- サイト停止時間帯（JST 0:00〜6:00）のため申し込まず、LINE で知らせた（候補は承認済みのまま）");
  } else if (summary.status === "failed") {
    lines.push(`- 失敗した段階: \`${summary.stage}\``);
  }
  appendFileSync(path, lines.join("\n") + "\n");
}

/** 失敗時の控えめな診断。画面のパス名と題名だけ（URL のクエリや画面の中身は出さない）。 */
async function dumpPageName(page: Page): Promise<void> {
  const pathname = (() => {
    try {
      return new URL(page.url()).pathname;
    } catch {
      return "(不明)";
    }
  })();
  console.error("[court-lottery-apply] diag path:", pathname);
  console.error("[court-lottery-apply] diag title:", await page.title().catch(() => ""));
}

async function main(): Promise<void> {
  const reporter = createSentryReporter(process.env.KOTO_SENTRY_DSN);
  const dryRun = process.env.KOTO_LOTTERY_APPLY_DRY_RUN === "1";

  const credentials = {
    userId: requireEnv("KOTO_USER_ID"),
    password: requireEnv("KOTO_PASSWORD"),
  };
  const lineConfig = {
    channelToken: requireEnv("KOTO_LINE_CHANNEL_TOKEN"),
    toUserId: requireEnv("KOTO_LINE_TO_USER_ID"),
  };
  const supabaseKey = requireEnv("KOTO_SUPABASE_SERVICE_ROLE_KEY");
  const store = createSupabaseLotteryStore(requireEnv("KOTO_SUPABASE_URL"), supabaseKey);
  const secrets = [
    credentials.userId,
    credentials.password,
    lineConfig.channelToken,
    lineConfig.toUserId,
    supabaseKey,
  ];

  const { browser, page } = await launchContextPage();
  try {
    const summary = await runLotteryApply({
      now: () => new Date(),
      dryRun,
      store,
      driver: createKotoLotteryApplyDriver(page, credentials, {
        stepDelayMs: effectiveRequestIntervalMs(),
      }),
      notify: (texts) => pushLineMessage(lineConfig, texts),
      reporter,
      isHoliday: isJapaneseHoliday,
      isSiteOpen: isKotoSiteOpen,
      secrets,
    });
    if (summary.status === "failed") {
      await dumpPageName(page).catch(() => undefined);
      process.exitCode = 1;
    } else if (summary.status === "done" && (summary.failed > 0 || summary.unverified > 0)) {
      process.exitCode = 1;
    }
    console.log("[court-lottery-apply] summary", summary);
    writeJobSummary(summary);
  } finally {
    await browser.close();
    await flushSentry();
  }
}

main().catch(async (e) => {
  // 例外の文に秘密や枠の中身が混ざらないよう、種類だけを出す。
  console.error("[court-lottery-apply] fatal", e instanceof Error ? e.name : typeof e);
  process.exitCode = 1;
  await flushSentry();
});
