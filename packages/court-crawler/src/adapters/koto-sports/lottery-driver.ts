/**
 * 江東区スポーツネットの抽選画面をたどる driver（Playwright・#398）。読み取りだけを行う。
 *
 * ⚠️ 申込を確定する操作は書かない。枠のセルのクリック（選択）や「次へ」（最大利用区分選択へ
 * 進むボタン）も押さない。申込は #399 で、LINE の承認を通ったときだけ別の部品が行う。
 *
 * 画面の流れ（2026-12-22 の spike で確認）: ログイン後のメニュー「抽選申込」→ 予約申込と同じ
 * 検索条件指定 → 検索 → 抽選申込状況（1 画面 = 1 日）。表示は対象月（4 か月先）の最初の
 * 土日祝から始まり、日送りの「次へ」リンクで土日祝だけを進む。月の最後の土日祝では
 * 「次へ」が押せなくなる。
 */
import type { Page } from "playwright";
import { parseReiwaDate } from "./parse.js";
import { parseLotteryCells } from "./lottery-parse.js";
import { safeContent, searchVolleyballWeekendGrid, waitForDateChange } from "./driver.js";
import type { LotteryCell } from "../../lottery/filter.js";

export interface LotteryMonth {
  year: number;
  month: number;
}

function step(msg: string): void {
  console.log(`[court-lottery] step: ${msg}`);
}

/**
 * 左メニューの項目を押す。メニューは JavaScript つきの `<a>` で、**いま開いている画面の項目は
 * リンクとして押せない形**になる（#399 マージ後テストで、申込一覧から申込一覧へ移ろうとして
 * 30 秒待って失敗した）。押せる形でなければ、いったん「トップページへ戻る」を経由してから押す。
 */
export async function clickLotteryMenu(page: Page, name: string): Promise<void> {
  const link = () => page.getByRole("link", { name, exact: true }).first();
  if ((await link().count()) === 0) {
    step(`メニュー「${name}」はこの画面では押せないので、トップページを経由する`);
    await page.getByRole("link", { name: "トップページへ戻る", exact: true }).first().click();
    await page.waitForLoadState("domcontentloaded").catch(() => undefined);
    await link().waitFor({ state: "visible", timeout: 15000 });
  }
  await link().click();
}

/** ログイン後、抽選申込 → 検索条件（体育館・バレー・全施設・土日祝）→ 検索 まで進める。 */
export async function openLotteryGrid(page: Page): Promise<void> {
  step("抽選申込");
  await clickLotteryMenu(page, "抽選申込");
  await searchVolleyballWeekendGrid(page);
  step("抽選申込状況を表示");
}

/** いま表示している日の年月（見出しの令和表記）。読めなければ null。 */
export async function currentLotteryMonth(page: Page): Promise<LotteryMonth | null> {
  const ymd = parseReiwaDate(await safeContent(page));
  if (!ymd) return null;
  return { year: Number(ymd.slice(0, 4)), month: Number(ymd.slice(5, 7)) };
}

export interface CollectLotteryOptions {
  /** 読む対象月。表示日がこの月を出たら止める。 */
  target: LotteryMonth;
  /** 前進して読む最大日数（暴走防止）。既定 20（1 か月の土日祝は多くても 12 日前後）。 */
  maxDays?: number;
  /** 日送りの間の待機（ms・politeness）。既定 1000。 */
  stepDelayMs?: number;
  /** 「次へ」が押せるまで待つ時間（ms）。月の最後の日は押せないので短くする。既定 5000。 */
  nextTimeoutMs?: number;
}

/** いまの表示日から「次へ」で進みながら、対象月の枠を全部読む。 */
export async function collectLotteryCells(
  page: Page,
  opts: CollectLotteryOptions,
): Promise<LotteryCell[]> {
  const maxDays = opts.maxDays ?? 20;
  const stepDelayMs = opts.stepDelayMs ?? 1000;
  const nextTimeoutMs = opts.nextTimeoutMs ?? 5000;
  const prefix = `${opts.target.year}-${String(opts.target.month).padStart(2, "0")}-`;

  const cells: LotteryCell[] = [];
  const seen = new Set<string>();
  for (let day = 0; day < maxDays; day++) {
    const html = await safeContent(page);
    const date = parseReiwaDate(html);
    if (!date || !date.startsWith(prefix) || seen.has(date)) break;
    seen.add(date);
    const read = parseLotteryCells(html);
    step(`${date} 枠 ${read.length}`);
    cells.push(...read);

    const next = page.getByRole("link", { name: "次へ", exact: true }).first();
    try {
      await next.click({ timeout: nextTimeoutMs });
    } catch {
      break; // 月の最後の土日祝（「次へ」が押せない）
    }
    if (!(await waitForDateChange(page, date))) break;
    await page.waitForTimeout(stepDelayMs);
  }
  return cells;
}
