import { describe, it, expect } from "vitest";
import { isKotoSiteOpen, isMonitoredVenue, KOTO_TARGET_FACILITIES } from "./config.js";

describe("isMonitoredVenue", () => {
  it("大体育室 半面だけを対象にする", () => {
    expect(isMonitoredVenue("スポーツ会館 大体育室 半面")).toBe(true);
    expect(isMonitoredVenue("東砂スポーツセンター 大体育室 半面")).toBe(true);
  });

  it("全面・小体育室は対象外", () => {
    expect(isMonitoredVenue("スポーツ会館 大体育室 全面")).toBe(false);
    expect(isMonitoredVenue("スポーツ会館 小体育室")).toBe(false);
  });

  it("対象 6 施設を保持する", () => {
    expect(KOTO_TARGET_FACILITIES).toHaveLength(6);
    expect(KOTO_TARGET_FACILITIES).toContain("深川北スポーツセンター");
  });
});

describe("isKotoSiteOpen", () => {
  // 実行環境（Actions は UTC）に依存しないよう、UTC の時刻で JST の境目を確かめる。
  it.each([
    ["JST 23:59（UTC 14:59）", "2026-12-26T14:59:00Z", true],
    ["JST 0:00（UTC 15:00）", "2026-12-26T15:00:00Z", false],
    ["JST 3:30（UTC 18:30・遅れた定期実行の実例）", "2026-12-26T18:30:20Z", false],
    ["JST 5:59（UTC 20:59）", "2026-12-26T20:59:59Z", false],
    ["JST 6:00（UTC 21:00）", "2026-12-26T21:00:00Z", true],
    ["JST 12:00（UTC 3:00）", "2026-12-27T03:00:00Z", true],
  ])("%s → %s", (_label, iso, open) => {
    expect(isKotoSiteOpen(new Date(iso))).toBe(open);
  });
});
