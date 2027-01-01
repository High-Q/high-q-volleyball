/**
 * 空き枠チェックの途絶えを見張る Sentry Cron Monitor への報告（#422）。
 * 起動は pg_cron → workflow_dispatch の長い経路（Vault・トークン・pg_net・GitHub）を通るため、
 * どこで止まっても「予定の時刻に報告が来ない」で気づけるよう、ジョブの始まりと終わりを報告する。
 * 見張りの設定はここから作る・更新する（Sentry の画面での設定は要らない）。
 * Sentry.init は createSentryReporter が済ませている前提（DSN 未設定なら enabled=false で呼ぶ）。
 */
import * as Sentry from "@sentry/node";

export const CRAWL_MONITOR_SLUG = "court-crawler-koto";

/** pg_cron の定時実行（supabase/ops/koto-dispatch/02_schedule.sql の koto-court-crawl）と揃える。 */
export const CRAWL_MONITOR_CONFIG = {
  schedule: { type: "crontab", value: "*/20 6-23 * * *" },
  timezone: "Asia/Tokyo",
  // 分。workflow_dispatch から runner が始まるまでの待ちを見込む。
  checkinMargin: 10,
  // 分。ワークフローの timeout-minutes と同じ。
  maxRuntime: 15,
  // 3 回続けて来なければ（約 1 時間）Issue にする。
  failureIssueThreshold: 3,
  recoveryThreshold: 1,
} as const satisfies Parameters<typeof Sentry.captureCheckIn>[1];

export interface CrawlCheckIn {
  finish(status: "ok" | "error"): void;
}

/** 始まりを報告し、終わりを報告する関数を返す。enabled=false なら何も送らない。 */
export function startCrawlCheckIn({ enabled }: { enabled: boolean }): CrawlCheckIn {
  if (!enabled) return { finish() {} };
  const checkInId = Sentry.captureCheckIn(
    { monitorSlug: CRAWL_MONITOR_SLUG, status: "in_progress" },
    CRAWL_MONITOR_CONFIG,
  );
  let finished = false;
  return {
    finish(status) {
      if (finished) return;
      finished = true;
      Sentry.captureCheckIn(
        { checkInId, monitorSlug: CRAWL_MONITOR_SLUG, status },
        CRAWL_MONITOR_CONFIG,
      );
    },
  };
}
