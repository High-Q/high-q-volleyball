/**
 * 【一時的な足場・#398 tasks 4.1】抽選画面の診断。PR 前に消す（tasks 6.3）。
 *
 * ログイン後、`KOTO_LOTTERY_STEPS` の手順どおりに画面をたどり、各画面の見出し・
 * ボタン名・リンク名・選択肢・表の構造をログに出す。抽選画面は申込期間にしか
 * 開かないため、feature branch から既存 workflow を dispatch して実画面を確かめる。
 *
 * ⚠️ public repo の Actions ログは誰でも読める。出力からは氏名（「様」を含む文字列）・
 * 利用者番号・セッション ID 系の値を消し、HTML 全文は出さない（`html:` で指定した要素だけ）。
 * ⚠️ 申込を確定する操作はしない。確定系の名前のボタン・リンクは押す前に拒否する。
 *
 * 手順の書き方（`;` 区切り）:
 *   link:名前 / button:名前      … 完全一致でクリック（名前の末尾に `*` で部分一致）
 *   button@フォーム名:名前        … form[name=フォーム名] の中のボタン
 *   select:name=value            … select[name=name] で value を選ぶ
 *   check:n                      … n 番目（0 始まり）のチェックボックスをチェック
 *   click:CSS セレクタ            … 要素をクリック（href の無い枠のセル等。確定系の名前なら拒否）
 *   html:CSS セレクタ             … その要素の outerHTML を伏せ字処理して出す
 *   dump:ラベル                   … その時点の画面を出す（手順ごとには出さない。実行時間 15 分の上限対策）
 *   wait:ms                      … 待つ
 */
import type { Page } from "playwright";
import { launchContextPage } from "./browser.js";
import { requireEnv } from "./env.js";
import { login } from "../adapters/koto-sports/index.js";

/** 押してはいけない名前（申込の確定・送信）。抽選の入口「抽選申込」等は通す。 */
const FORBIDDEN_CLICK = /申込(む|する|確定|を確定)|申し込む|予約する|登録する|送信|確認画面へ|申込内容/;

/** 値を出さない input の name（セッション・利用者・認証）。 */
const SECRET_INPUT = /sess|riyosha|user|pass|token|login/i;

let redactTargets: string[] = [];

function redact(text: string): string {
  let out = text;
  for (const s of redactTargets) if (s) out = out.split(s).join("[伏せ字]");
  // 氏名は「〇〇 様」の形で出る想定。様を含む短い語は丸ごと伏せる。
  out = out.replace(/[^\s"'<>]{0,20}\s*様/g, "[名前]");
  return out;
}

function log(label: string, value: unknown): void {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  console.log(`[lottery-diag] ${label}: ${redact(text)}`);
}

/** ブラウザ側で画面の要素を集める（tsconfig に DOM 型が無いので文字列で渡す）。 */
const COLLECT_SCRIPT = `(() => {
  const SECRET = ${SECRET_INPUT.toString()};
  const t = (s) => (s || "").replace(/\\s+/g, " ").trim();
  const short = (s, n = 60) => { const v = t(s); return v.length > n ? v.slice(0, n) + "…" : v; };
  const visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  const headings = [...document.querySelectorAll("h1,h2,h3,h4,caption,.title,.ttl,th.title")]
    .filter(visible).map((e) => short(e.textContent)).filter(Boolean).slice(0, 30);
  const buttons = [...document.querySelectorAll("button,input[type=button],input[type=submit],input[type=image]")]
    .filter(visible).map((e) => {
      const f = e.form ? e.form.getAttribute("name") : null;
      const name = short(e.textContent || e.value || e.alt || e.title, 40);
      const img = e.type === "image" ? " [img:" + (e.getAttribute("src") || "").split("/").pop() + "]" : "";
      return name || img ? (f ? f + ":" : "") + name + img : "";
    }).filter(Boolean).slice(0, 80);
  const links = [...document.querySelectorAll("a")].filter(visible)
    .map((e) => short(e.textContent || e.title, 40)).filter(Boolean).slice(0, 80);
  const selects = [...document.querySelectorAll("select")].map((s) => ({
    name: s.getAttribute("name"),
    form: s.form ? s.form.getAttribute("name") : null,
    selected: short(s.options[s.selectedIndex] ? s.options[s.selectedIndex].text : ""),
    options: [...s.options].slice(0, 40).map((o) => o.value + "=" + short(o.text, 30)),
  }));
  const checks = [...document.querySelectorAll("input[type=checkbox],input[type=radio]")].map((c, i) => {
    const label = c.id ? document.querySelector('label[for="' + c.id + '"]') : c.closest("label");
    return i + ":" + c.type + ":" + c.getAttribute("name") + "=" + short(c.value, 20) + (c.checked ? "*" : "") + " " + short(label ? label.textContent : (c.parentElement ? c.parentElement.textContent : ""), 20);
  }).slice(0, 60);
  const cellDesc = (td) => {
    const inner = [...td.querySelectorAll("input,img,a")].slice(0, 3).map((x) => {
      const n = x.getAttribute("name") || "";
      const v = SECRET.test(n) ? "***" : short(x.getAttribute("value") || "", 20);
      return x.tagName.toLowerCase() + (x.getAttribute("type") ? "[" + x.getAttribute("type") + "]" : "") +
        (n ? "{" + n + "=" + v + "}" : "") + (x.getAttribute("src") ? "<" + x.getAttribute("src").split("/").pop() + ">" : "") +
        (x.getAttribute("alt") ? "'" + short(x.getAttribute("alt"), 20) + "'" : "");
    }).join(" ");
    return td.tagName.toLowerCase() + (td.className ? "." + String(td.className).split(/\\s+/).join(".") : "") +
      (td.colSpan > 1 ? " colspan=" + td.colSpan : "") + " |" + short(td.textContent, 30) + "|" + (inner ? " " + inner : "");
  };
  const tables = [...document.querySelectorAll("table")].map((tb, i) => ({ tb, i }))
    .filter(({ tb }) => tb.rows.length >= 2 && !tb.querySelector("table")).slice(0, 12)
    .map(({ tb, i }) => ({
      index: i,
      id: tb.id || null,
      cls: tb.className || null,
      rows: tb.rows.length,
      sample: [...tb.rows].slice(0, 6).map((r) => [...r.cells].slice(0, 10).map(cellDesc)),
    }));
  return { title: document.title, url: location.origin + location.pathname, headings, buttons, links, selects, checks, tables };
})()`;

async function dumpPage(page: Page, label: string): Promise<void> {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  const info = (await page.evaluate(COLLECT_SCRIPT)) as Record<string, unknown>;
  console.log(`[lottery-diag] ===== ${label} =====`);
  for (const [k, v] of Object.entries(info)) {
    if (k === "tables") {
      for (const tb of v as unknown[]) log("table", tb);
    } else {
      log(k, v);
    }
  }
}

/** 指定要素の outerHTML を伏せ字処理して出す（テスト用 HTML の材料・tasks 4.4）。 */
async function dumpHtml(page: Page, selector: string): Promise<void> {
  const loc = page.locator(selector);
  const n = await loc.count();
  log("html-count", `${selector} → ${n}`);
  for (let i = 0; i < Math.min(n, 3); i++) {
    const html = await loc.nth(i).evaluate((el: any) => String(el.outerHTML));
    console.log(`[lottery-diag] ----- html ${selector} #${i} begin -----`);
    console.log(redact(sanitizeHtml(html)));
    console.log(`[lottery-diag] ----- html ${selector} #${i} end -----`);
  }
}

/** HTML から秘密系 input の value を伏せる。 */
function sanitizeHtml(html: string): string {
  return html.replace(/<input\b[^>]*>/gi, (tag) => {
    const name = /name="([^"]*)"/i.exec(tag)?.[1] ?? "";
    return SECRET_INPUT.test(name) ? tag.replace(/value="[^"]*"/i, 'value="***"') : tag;
  });
}

function byName(raw: string): { name: string | RegExp; exact: boolean } {
  return raw.endsWith("*")
    ? { name: raw.slice(0, -1), exact: false }
    : { name: raw, exact: true };
}

async function runStep(page: Page, step: string): Promise<void> {
  const i = step.indexOf(":");
  const kind = step.slice(0, i).trim();
  const arg = step.slice(i + 1).trim();
  if (kind === "wait") {
    await page.waitForTimeout(Number(arg) || 1000);
    return;
  }
  if (kind === "dump") {
    await dumpPage(page, arg || "dump");
    return;
  }
  if (kind === "html") {
    await dumpHtml(page, arg);
    return;
  }
  if (kind === "select") {
    const [name, value] = arg.split("=");
    await page.locator(`select[name="${name}"]`).first().selectOption(value ?? "");
    return;
  }
  if (kind === "check") {
    await page.getByRole("checkbox").nth(Number(arg)).check();
    return;
  }
  if (kind === "click") {
    const el = page.locator(arg).first();
    const label = await el.innerText().catch(() => "");
    if (FORBIDDEN_CLICK.test(label)) throw new Error(`確定系の操作は押さない: ${label}`);
    await el.click();
    await page.waitForTimeout(1000); // politeness
    return;
  }
  if (kind === "link" || kind.startsWith("button")) {
    if (FORBIDDEN_CLICK.test(arg)) throw new Error(`確定系の操作は押さない: ${arg}`);
    const { name, exact } = byName(arg);
    const [role, form] = kind.split("@") as ["link" | "button", string | undefined];
    const scope = form ? page.locator(`form[name="${form}"]`) : page;
    await scope.getByRole(role, { name, exact }).first().click();
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.waitForTimeout(1000); // politeness
    return;
  }
  throw new Error(`知らない手順: ${step}`);
}

async function main(): Promise<void> {
  const credentials = {
    userId: requireEnv("KOTO_USER_ID"),
    password: requireEnv("KOTO_PASSWORD"),
  };
  redactTargets = [credentials.userId, credentials.password];
  const steps = (process.env.KOTO_LOTTERY_STEPS ?? "")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);

  const { browser, page } = await launchContextPage();
  try {
    try {
      await login(page, credentials);
    } catch (e) {
      log("login-error", e instanceof Error ? e.message.split("\n")[0] : String(e));
      await dumpPage(page, "ログイン失敗時").catch(() => undefined);
      process.exitCode = 1;
      return;
    }
    await dumpPage(page, "ログイン後");
    for (const [n, s] of steps.entries()) {
      log("step", `${n + 1}/${steps.length} ${s}`);
      try {
        await runStep(page, s);
      } catch (e) {
        log("step-error", e instanceof Error ? e.message.split("\n")[0] : String(e));
        await dumpPage(page, `失敗時: ${s}`);
        process.exitCode = 1;
        return;
      }
    }
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error("[lottery-diag] fatal", e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
