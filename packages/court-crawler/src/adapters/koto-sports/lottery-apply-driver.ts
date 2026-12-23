/**
 * 江東区スポーツネットの抽選の申込をたどる driver（Playwright・#399）。
 *
 * 画面の流れ（2026-12-22 の spike で確認。design「spike 結果」）:
 *   抽選申込状況（gml_c_datetime_sel）でセルを選ぶ → 画像ボタン「次へ」→
 *   最大利用区分選択（gml_c_saidai）で「半面」の O → 「次へ」→
 *   最小利用区分選択（gml_c_saisyou）で「半面」の O → 「次へ」→ 「内容確認へ」→
 *   申込内容確認（gml_c_info_conf）→ 確定ボタン → 確認ダイアログ → 送信
 *
 * 取消（置き換え・2026-12-23 の spike で確認）: 申込一覧（gml_s_c_list）の行の「取消」→
 *   抽選申込取消内容の確認（gml_s_c_cancel_conf）→ 画像ボタン「取消」→ 確認ダイアログ → 送信
 *
 * ⚠️ 申込を確定するのは {@link submit} の 1 か所だけ。確定ボタンの名前「抽選申込」は
 * メニューの入口リンクと同じなので、名前では探さず「画像ボタンで src が
 * btn-takinou-tyusenmosikomi」のものがちょうど 1 つあるときだけ押す。確認ダイアログは
 * 文言が「抽選申込を確定してもよろしいですか？」のときだけ受け入れ、それ以外は断る。
 * ⚠️ 取消を確定するのは confirmCancel の 1 か所だけ。取消の確定ボタンの名前「取消」は一覧の
 * ボタンと同じなので、名前では探さず「取消の確認画面で、画像ボタンの src が btn-cancel」の
 * ものがちょうど 1 つあるときだけ押す。確認ダイアログは「抽選申込を取消してもよろしいですか？」
 * のときだけ受け入れる。
 *
 * 公開されるログには段階名だけを出し、日付・施設・時間帯や画面の属性・URL を出さない。
 */
import type { Dialog, Page } from "playwright";
import { login, safeContent, waitForDateChange, type KotoCredentials } from "./driver.js";
import { clickLotteryMenu, openLotteryGrid } from "./lottery-driver.js";
import { parseReiwaDate } from "./parse.js";
import { findCancelRowIndex, findLotteryCell, parseReservationTable } from "./lottery-apply-parse.js";
import type { LotteryApplyDriver } from "../../run/lottery-apply.js";
import type { SlotView } from "../../lottery/types.js";

/** 確定の確認ダイアログの文言（onConfirm の window.confirm）。 */
export const LOTTERY_CONFIRM_DIALOG = "抽選申込を確定してもよろしいですか？";
/** 取消の確定の確認ダイアログの文言（取消の確認画面の onConfirm）。 */
export const LOTTERY_CANCEL_DIALOG = "抽選申込を取消してもよろしいですか？";
/** 取消の確定ボタン（取消の確認画面の画像ボタン）。 */
const CANCEL_CONFIRM_BUTTON = 'input[type="image"][src*="btn-cancel"]';
/** 申込一覧の行の「取消」ボタン（確認画面へ移るだけ）。 */
const LIST_CANCEL_BUTTON = 'input[type="button"][value="取消"][onclick^="OnCancel("]';
/** 確定ボタン（申込内容確認の画像ボタン）。 */
const SUBMIT_BUTTON = 'input[type="image"][src*="btn-takinou-tyusenmosikomi"]';
/** 最大・最小利用区分選択の「半面」の O と、選んだあとの表示。 */
const HALF_O = 'tr:has(> td:text-is("半面")) input[type="image"][title="O"]';
const HALF_SELECTED = 'tr:has(> td:text-is("半面")) td.selected';

export interface LotteryApplyDriverOptions {
  /** 操作の間の待機（ms・politeness）。既定 1000。 */
  stepDelayMs?: number;
  /** 画面の切り替わりを待つ時間（ms）。既定 20000。 */
  navTimeoutMs?: number;
  /** 目的の日まで「次へ」で進む最大日数（暴走防止）。既定 20。 */
  maxDays?: number;
}

function step(msg: string): void {
  console.log(`[court-lottery-apply] step: ${msg}`);
}

/** 確認ダイアログの文言のうち、メニュー移動のときでも決して受け入れないもの。 */
const NEVER_ACCEPT_DIALOG = /確定|取消|取り消|ログアウト/;

async function waitForLotteryPage(page: Page, path: RegExp, label: string, timeoutMs: number): Promise<void> {
  try {
    await page.waitForURL(path, { timeout: timeoutMs });
  } catch {
    throw new Error(`「${label}」の画面に進めませんでした`);
  }
  await page.waitForLoadState("domcontentloaded").catch(() => undefined);
}

/**
 * メニューのリンクで別の画面へ移る。申込の途中の画面からだと「画面を離れる」確認ダイアログが
 * 出る（spike で確認）ので、そのときだけ受け入れる。申込・取消の確定やログアウトに当たる文言の
 * ダイアログは断る。文言はサイトの決まり文句なので記録のためにログへ出す。
 */
export async function viaLotteryMenu<T>(page: Page, fn: () => Promise<T>): Promise<T> {
  const onDialog = (d: Dialog) => {
    const message = d.message().trim();
    const leave =
      message !== LOTTERY_CONFIRM_DIALOG &&
      message !== LOTTERY_CANCEL_DIALOG &&
      !NEVER_ACCEPT_DIALOG.test(message);
    step(`メニュー移動のダイアログ（${leave ? "受け入れ" : "拒否"}）: ${message.slice(0, 60)}`);
    void (leave ? d.accept() : d.dismiss());
  };
  page.on("dialog", onDialog);
  try {
    return await fn();
  } finally {
    page.off("dialog", onDialog);
  }
}

/** メニューから抽選の申込一覧（抽選申込内容一覧）を開いて読む。候補通知と申込ジョブで使う。 */
export async function readLotteryAppliedSlots(
  page: Page,
  opts: Pick<LotteryApplyDriverOptions, "stepDelayMs" | "navTimeoutMs"> = {},
): Promise<SlotView[]> {
  step("申込一覧");
  // すでに申込一覧にいるなら移らずに読む（いまの画面のメニュー項目は押せないため）。
  // この画面にいる間は操作をしていないので、表示されている内容がいまの申込一覧。
  if (!/\/gml_s_c_list$/.test(new URL(page.url()).pathname)) {
    await viaLotteryMenu(page, async () => {
      await clickLotteryMenu(page, "抽選申込内容の確認と削除");
      await waitForLotteryPage(page, /gml_s_c_list/, "抽選申込内容一覧", opts.navTimeoutMs ?? 20000);
    });
    await page.waitForTimeout(opts.stepDelayMs ?? 1000);
  }
  return parseReservationTable(await safeContent(page));
}

export function createKotoLotteryApplyDriver(
  page: Page,
  cred: KotoCredentials,
  opts: LotteryApplyDriverOptions = {},
): LotteryApplyDriver {
  const stepDelayMs = opts.stepDelayMs ?? 1000;
  const navTimeoutMs = opts.navTimeoutMs ?? 20000;
  const maxDays = opts.maxDays ?? 20;
  const pause = () => page.waitForTimeout(stepDelayMs);

  const waitForPage = (path: RegExp, label: string) => waitForLotteryPage(page, path, label, navTimeoutMs);
  const viaMenu = <T>(fn: () => Promise<T>) => viaLotteryMenu(page, fn);

  /** 画像ボタン「次へ」（日送りのリンク「次へ」とは別物）。 */
  async function clickNextButton(): Promise<void> {
    await page.getByRole("button", { name: "次へ", exact: true }).first().click();
    await pause();
  }

  async function selectHalf(label: string): Promise<void> {
    const o = page.locator(HALF_O);
    if ((await o.count()) !== 1) throw new Error(`${label}に「半面」の選択肢がありません`);
    await o.click();
    await pause();
    if ((await page.locator(HALF_SELECTED).count()) !== 1) {
      throw new Error(`${label}で「半面」を選べませんでした`);
    }
  }

  return {
    login: () => login(page, cred),

    readAppliedSlots: () => readLotteryAppliedSlots(page, { stepDelayMs, navTimeoutMs }),

    async prepare(c) {
      step("抽選申込状況");
      await viaMenu(() => openLotteryGrid(page));

      step("目的の日へ");
      for (let day = 0; ; day++) {
        const shown = parseReiwaDate(await safeContent(page));
        if (shown === c.slotDate) break;
        if (!shown || shown > c.slotDate || day >= maxDays) {
          throw new Error("抽選申込状況に目的の日が見つかりませんでした");
        }
        await page.getByRole("link", { name: "次へ", exact: true }).first().click({ timeout: 5000 });
        if (!(await waitForDateChange(page, shown))) {
          throw new Error("抽選申込状況の日送りが進みませんでした");
        }
        await pause();
      }

      step("枠のセルを選ぶ");
      const cell = findLotteryCell(await safeContent(page), c);
      if (!cell) throw new Error("目的の枠のセルが見つかりませんでした（受付のない枠か、画面の変化）");
      await page.locator(`a.number[id="${cell.id}"]`).click();
      await pause();
      if ((await page.locator("td.selected").count()) < 1) {
        throw new Error("枠のセルを選べませんでした");
      }

      step("最大利用区分選択");
      await clickNextButton();
      await waitForPage(/gml_c_saidai/, "最大利用区分選択");
      await selectHalf("最大利用区分選択");

      step("最小利用区分選択");
      await clickNextButton();
      await waitForPage(/gml_c_saisyou/, "最小利用区分選択");
      await selectHalf("最小利用区分選択");
      await clickNextButton(); // 抽選申込リストと「内容確認へ」を出す（同じ画面のまま）

      step("申込内容確認");
      await page.getByRole("button", { name: "内容確認へ", exact: true }).first().click();
      await waitForPage(/gml_c_info_conf/, "申込内容確認");
      await pause();
      return { applicants: cell.applicants, capacity: cell.capacity };
    },

    async readConfirmation() {
      if (!/gml_c_info_conf/.test(page.url())) throw new Error("申込内容確認の画面ではありません");
      return parseReservationTable(await safeContent(page));
    },

    async prepareCancel(row) {
      await readLotteryAppliedSlots(page, { stepDelayMs, navTimeoutMs });
      const index = findCancelRowIndex(await safeContent(page), row);
      if (index === null) throw new Error("申込一覧に、取り消す申込の取消ボタンが見つかりませんでした");
      step("取消の確認画面");
      const button = page.locator("table.reservation tbody tr").nth(index).locator(LIST_CANCEL_BUTTON);
      if ((await button.count()) !== 1) throw new Error("取り消す申込の取消ボタンが 1 つに定まりませんでした");
      await button.click();
      await waitForPage(/gml_s_c_cancel_conf/, "抽選申込取消内容の確認");
      await pause();
      return parseReservationTable(await safeContent(page));
    },

    async confirmCancel() {
      // ⚠️ 取消を確定する唯一の操作。
      if (!/gml_s_c_cancel_conf/.test(page.url())) throw new Error("取消の確認画面ではありません");
      const button = page.locator(CANCEL_CONFIRM_BUTTON);
      if ((await button.count()) !== 1) throw new Error("取消の確定ボタンが 1 つに定まりませんでした");

      let accepted = false;
      const onDialog = (d: Dialog) => {
        if (d.type() === "confirm" && d.message().trim() === LOTTERY_CANCEL_DIALOG) {
          accepted = true;
          void d.accept();
        } else {
          void d.dismiss();
        }
      };
      page.on("dialog", onDialog);
      try {
        step("取消の確定");
        await button.click();
        await page.waitForURL((url) => !/gml_s_c_cancel_conf/.test(url.pathname), { timeout: navTimeoutMs });
      } catch (e) {
        if (!accepted) throw new Error("取消の確認ダイアログが出ませんでした（取り消していません）");
        throw e;
      } finally {
        page.off("dialog", onDialog);
      }
      await page.waitForLoadState("domcontentloaded").catch(() => undefined);
      const headings = await page
        .locator("h1, h2")
        .allInnerTexts()
        .catch(() => [] as string[]);
      step(`取消の完了画面 見出し=${headings.map((h) => h.trim()).filter((h) => h && !/\d/.test(h)).join(" / ")}`);
      await pause();
    },

    async submit() {
      // ⚠️ 申込を確定する唯一の操作。
      if (!/gml_c_info_conf/.test(page.url())) throw new Error("申込内容確認の画面ではありません");
      const button = page.locator(SUBMIT_BUTTON);
      if ((await button.count()) !== 1) throw new Error("確定ボタンが 1 つに定まりませんでした");

      let accepted = false;
      const onDialog = (d: Dialog) => {
        if (d.type() === "confirm" && d.message().trim() === LOTTERY_CONFIRM_DIALOG) {
          accepted = true;
          void d.accept();
        } else {
          void d.dismiss();
        }
      };
      page.on("dialog", onDialog);
      try {
        step("確定");
        await button.click();
        await page.waitForURL((url) => !/gml_c_info_conf/.test(url.pathname), { timeout: navTimeoutMs });
      } catch (e) {
        if (!accepted) throw new Error("確定の確認ダイアログが出ませんでした（確定していません）");
        throw e;
      } finally {
        page.off("dialog", onDialog);
      }
      await page.waitForLoadState("domcontentloaded").catch(() => undefined);
      // 完了画面の文言を記録する（成否の判定には使わない）。日付などを含む見出しは出さない。
      const headings = await page
        .locator("h1, h2")
        .allInnerTexts()
        .catch(() => [] as string[]);
      step(`完了画面 見出し=${headings.map((h) => h.trim()).filter((h) => h && !/\d/.test(h)).join(" / ")}`);
      await pause();
    },
  };
}
