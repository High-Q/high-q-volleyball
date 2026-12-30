import { beforeEach, describe, expect, it, vi } from "vitest";

const { captureCheckIn } = vi.hoisted(() => ({
  captureCheckIn: vi.fn<(...args: unknown[]) => string>(),
}));
vi.mock("@sentry/node", () => ({ captureCheckIn }));

import { CRAWL_MONITOR_CONFIG, CRAWL_MONITOR_SLUG, startCrawlCheckIn } from "./cron-monitor.js";

describe("startCrawlCheckIn", () => {
  beforeEach(() => {
    captureCheckIn.mockReset();
    captureCheckIn.mockReturnValue("check-in-1");
  });

  it("有効なら始まりと成功を同じ checkInId と見張りの設定で送る", () => {
    const checkIn = startCrawlCheckIn({ enabled: true });
    checkIn.finish("ok");

    expect(captureCheckIn).toHaveBeenCalledTimes(2);
    expect(captureCheckIn).toHaveBeenNthCalledWith(
      1,
      { monitorSlug: CRAWL_MONITOR_SLUG, status: "in_progress" },
      CRAWL_MONITOR_CONFIG,
    );
    expect(captureCheckIn).toHaveBeenNthCalledWith(
      2,
      { checkInId: "check-in-1", monitorSlug: CRAWL_MONITOR_SLUG, status: "ok" },
      CRAWL_MONITOR_CONFIG,
    );
  });

  it("失敗なら error を送る", () => {
    startCrawlCheckIn({ enabled: true }).finish("error");

    expect(captureCheckIn).toHaveBeenLastCalledWith(
      { checkInId: "check-in-1", monitorSlug: CRAWL_MONITOR_SLUG, status: "error" },
      CRAWL_MONITOR_CONFIG,
    );
  });

  it("無効なら何も送らない", () => {
    startCrawlCheckIn({ enabled: false }).finish("ok");

    expect(captureCheckIn).not.toHaveBeenCalled();
  });

  it("finish を 2 回呼んでも 2 回目は送らない", () => {
    const checkIn = startCrawlCheckIn({ enabled: true });
    checkIn.finish("ok");
    checkIn.finish("error");

    expect(captureCheckIn).toHaveBeenCalledTimes(2);
  });

  it("見張りは JST 6〜24 時の 20 分ごと・約 1 時間来なければ Issue にする", () => {
    expect(CRAWL_MONITOR_SLUG).toBe("court-crawler-koto");
    expect(CRAWL_MONITOR_CONFIG).toEqual({
      schedule: { type: "crontab", value: "*/20 6-23 * * *" },
      timezone: "Asia/Tokyo",
      checkinMargin: 10,
      maxRuntime: 15,
      failureIssueThreshold: 3,
      recoveryThreshold: 1,
    });
  });
});
