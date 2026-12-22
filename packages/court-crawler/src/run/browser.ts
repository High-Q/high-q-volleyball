/**
 * 江東区スポーツネット用のブラウザ起動設定（空き枠 crawl・抽選候補で共有）。
 * 診断と本番、空き枠と抽選で環境差を作らないよう、context の作り方をここに集約する。
 */
import { chromium, type Browser, type Page } from "playwright";

/** 実ブラウザに近い context（headless・自動化検知の回避）。crawl / 診断で共通に使う。 */
export const CONTEXT_OPTIONS = {
  locale: "ja-JP",
  timezoneId: "Asia/Tokyo",
  userAgent:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  extraHTTPHeaders: { "Accept-Language": "ja,en-US;q=0.9,en;q=0.8" },
} as const;

/**
 * browser を起動し、本番と同じ context / page を返す（診断と本番の環境差を作らない）。
 * ローカル動作確認用: KOTO_HEADFUL=1 でブラウザを表示して遷移を目視できる。
 */
export async function launchContextPage(): Promise<{ browser: Browser; page: Page }> {
  const browser = await chromium.launch({
    headless: !process.env.KOTO_HEADFUL,
    args: ["--disable-blink-features=AutomationControlled"],
  });
  const context = await browser.newContext(CONTEXT_OPTIONS);
  const page = await context.newPage();
  return { browser, page };
}

/** 失敗時の軽量診断: 現在 URL と、見えているボタン/リンクの名前を出す（PII なし想定）。 */
export async function dumpControls(page: Page): Promise<void> {
  const clean = (texts: string[]) =>
    texts
      .map((t) => t.replace(/\s+/g, " ").trim())
      .filter((t) => t.length > 0 && t.length < 40)
      .slice(0, 40);
  const [title, buttons, links] = await Promise.all([
    page.title(),
    page.getByRole("button").allInnerTexts(),
    page.getByRole("link").allInnerTexts(),
  ]);
  console.error("[court-crawler] diag url:", page.url());
  console.error("[court-crawler] diag title:", title);
  console.error("[court-crawler] diag buttons:", JSON.stringify(clean(buttons)));
  console.error("[court-crawler] diag links:", JSON.stringify(clean(links)));
}
