/**
 * 【一時的な足場・#400 tasks 2.1】抽選の結果の画面の診断。PR 前に消す（tasks 2.6）。
 * （#399 の診断 `155ad3d` の暗号化を戻し、操作はメニューのリンクだけに絞った）
 *
 * ログイン後のメニュー → 抽選申込内容の確認と削除 → `KOTO_RESULT_LINKS` で指定したメニューの
 * リンク、の順に画面を移り、各画面の見出し・ボタン名・リンク名・表の全行・表の HTML を出す。
 * 結果の画面は当選確認期間（毎月 2〜7 日。1 月は 4〜7 日）にしか見られないため、feature branch
 * から既存 workflow を dispatch して実画面を確かめる。
 *
 * ⚠️ 当選辞退は取り消しできず、利用申請のあとの取消は当選の無効につながる（公社の案内）。
 *    この診断はメニューのリンクで画面を移ることだけを行い、ボタン・画像ボタンは一切押さない。
 *    リンクも {@link assertMenuLink} を通った名前だけを押す。確認ダイアログは、辞退・申請・
 *    確定・取消・ログアウトに当たる文言なら断る（画面を離れる確認だけ受け入れる）。
 * ⚠️ 画面にはオーナーの申込・当選（日付・施設・申込番号）が出る。public な Actions ログに
 *    平文で出さないため、公開鍵（KOTO_DIAG_PUBKEY）がなければ動かない。出力は全部ためて、
 *    最後に 1 行の暗号文（RSA-OAEP で包んだ AES-256-GCM）だけを出す。
 */
import { constants, createCipheriv, publicEncrypt, randomBytes } from "node:crypto";
import type { Dialog, Page } from "playwright";
import { launchContextPage } from "./browser.js";
import { requireEnv } from "./env.js";
import { clickLotteryMenu, login } from "../adapters/koto-sports/index.js";

/** 押さないリンクの名前（辞退・取消・確定・申込の入口・ログアウト）。 */
const FORBIDDEN_LINK = /辞退|取消|取り消|削除する|確定|ログアウト|^抽選申込$|^予約申込$/;
/** 押してよいリンクは、抽選の結果・当選に関わるメニューだけ。 */
const RESULT_LINK = /抽選|当選|結果/;
/**
 * 名前に「抽選・当選・結果」を含まないが、押してよいメニュー（完全一致）。1/2 の試しで、抽選のあとは
 * 抽選の申込一覧が 0 件になり、結果のメニューもないと分かった。予約の一覧（URL が gml_s_z_result_list）に
 * 当選が出る可能性があるため、一覧を開くだけなら許す（行の取消ボタンは押さない）。
 */
const EXTRA_MENU_LINKS = new Set(["予約申込内容の確認と削除"]);
/** 受け入れない確認ダイアログの文言。 */
const NEVER_ACCEPT_DIALOG = /確定|取消|取り消|辞退|申請|ログアウト/;
/** 申込一覧の入口（#399 で確認済み。削除の画面ではなく一覧へ移るだけ）。 */
const APPLIED_LIST_LINK = "抽選申込内容の確認と削除";

function assertMenuLink(name: string): void {
  if (FORBIDDEN_LINK.test(name)) throw new Error(`押さないリンク: ${name}`);
  if (!RESULT_LINK.test(name) && !EXTRA_MENU_LINKS.has(name)) throw new Error(`抽選の結果に関わるリンクではない: ${name}`);
}

/** 値を出さない input の name（セッション・利用者・認証）。 */
const SECRET_INPUT = /sess|riyosha|user|pass|token|login/i;

let redactTargets: string[] = [];

function redact(text: string): string {
  let out = text;
  for (const s of redactTargets) if (s) out = out.split(s).join("[伏せ字]");
  out = out.replace(/(sess(?:ion)?_?id=)[^&'"\s)]+/gi, "$1***");
  out = out.replace(/[^\s"'<>]{0,20}\s*様/g, "[名前]");
  return out;
}

const SEAL_KEY = (() => {
  const raw = process.env.KOTO_DIAG_PUBKEY?.trim() || "";
  return raw && !raw.startsWith("-----BEGIN") ? Buffer.from(raw, "base64").toString("utf8") : raw;
})();
const sealed: string[] = [];

function out(line: string): void {
  sealed.push(line);
}

function flushSealed(): void {
  if (sealed.length === 0) return;
  const key = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(sealed.join("\n"), "utf8"), cipher.final()]);
  const k = publicEncrypt({ key: SEAL_KEY, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, key);
  const blob = {
    k: k.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: data.toString("base64"),
  };
  console.log(`[result-diag] sealed: ${Buffer.from(JSON.stringify(blob)).toString("base64")}`);
  sealed.length = 0;
}

function log(label: string, value: unknown): void {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  out(`[result-diag] ${label}: ${redact(text)}`);
}

/** 公開のログには段階名だけを出す（中身は暗号文の中）。 */
function step(msg: string): void {
  console.log(`[result-diag] step: ${msg}`);
}

/** ブラウザ側で画面の要素を集める（tsconfig に DOM 型が無いので文字列で渡す）。 */
const COLLECT_SCRIPT = `(() => {
  const SECRET = ${SECRET_INPUT.toString()};
  const t = (s) => (s || "").replace(/\\s+/g, " ").trim();
  const short = (s, n = 80) => { const v = t(s); return v.length > n ? v.slice(0, n) + "…" : v; };
  const visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  const fnOf = (el) => short(el.getAttribute("onclick") || el.getAttribute("href") || "", 160);
  const headings = [...document.querySelectorAll("h1,h2,h3,h4,caption,.title,.ttl,th.title")]
    .filter(visible).map((e) => short(e.textContent)).filter(Boolean).slice(0, 30);
  const buttons = [...document.querySelectorAll("button,input[type=button],input[type=submit],input[type=image]")]
    .filter(visible).map((e) => ({
      form: e.form ? e.form.getAttribute("name") : null,
      name: short(e.textContent || e.value || e.alt || e.title, 40),
      img: e.type === "image" ? (e.getAttribute("src") || "").split("/").pop() : null,
      fn: fnOf(e),
    })).slice(0, 80);
  const links = [...document.querySelectorAll("a")].filter(visible)
    .map((e) => ({ name: short(e.textContent || e.title, 40), fn: fnOf(e) }))
    .filter((l) => l.name).slice(0, 80);
  const cellDesc = (td) => {
    const inner = [...td.querySelectorAll("input,img,a,span")].slice(0, 4).map((x) => {
      const n = x.getAttribute("name") || "";
      const v = SECRET.test(n) ? "***" : short(x.getAttribute("value") || "", 30);
      return x.tagName.toLowerCase() + (x.getAttribute("type") ? "[" + x.getAttribute("type") + "]" : "") +
        (x.className ? "." + String(x.className).split(/\\s+/).join(".") : "") +
        (n ? "{" + n + "=" + v + "}" : (v ? "{value=" + v + "}" : "")) +
        (x.getAttribute("src") ? "<" + x.getAttribute("src").split("/").pop() + ">" : "") +
        (x.getAttribute("onclick") ? " onclick=" + short(x.getAttribute("onclick"), 160) : "");
    }).join(" ");
    return td.tagName.toLowerCase() + (td.className ? "." + String(td.className).split(/\\s+/).join(".") : "") +
      (td.colSpan > 1 ? " colspan=" + td.colSpan : "") + " |" + short(td.textContent, 60) + "|" + (inner ? " " + inner : "");
  };
  const tables = [...document.querySelectorAll("table")].map((tb, i) => ({ tb, i }))
    .filter(({ tb }) => tb.rows.length >= 1 && !tb.querySelector("table")).slice(0, 15)
    .map(({ tb, i }) => ({
      index: i,
      id: tb.id || null,
      cls: tb.className || null,
      rows: tb.rows.length,
      cells: [...tb.rows].slice(0, 30).map((r) => [...r.cells].slice(0, 12).map(cellDesc)),
    }));
  // お知らせ・案内の本文（抽選の結果や当選確認の案内が出ていないかを見る）。メニューは除く。
  const main = document.querySelector("#contents, #main, .contents, .main, main") || document.body;
  const text = short(main ? main.innerText : "", 3000);
  return { title: document.title, url: location.origin + location.pathname, headings, buttons, links, tables, text };
})()`;

/** HTML から秘密系 input の value を伏せる。 */
function sanitizeHtml(html: string): string {
  return html.replace(/<input\b[^>]*>/gi, (tag) => {
    const name = /name="([^"]*)"/i.exec(tag)?.[1] ?? "";
    return SECRET_INPUT.test(name) ? tag.replace(/value="[^"]*"/i, 'value="***"') : tag;
  });
}

async function dumpPage(page: Page, label: string): Promise<void> {
  await page.waitForLoadState("domcontentloaded").catch(() => undefined);
  const info = (await page.evaluate(COLLECT_SCRIPT)) as Record<string, unknown>;
  out(`[result-diag] ===== ${label} =====`);
  for (const [k, v] of Object.entries(info)) {
    if (k === "tables") for (const tb of v as unknown[]) log("table", tb);
    else log(k, v);
  }
  // テスト用 HTML の材料（tasks 2.5）。表は reservation 以外の形かもしれないので、main の中の表を全部出す。
  const tables = page.locator("table");
  const n = Math.min(await tables.count(), 15);
  for (let i = 0; i < n; i++) {
    const html = await tables.nth(i).evaluate((el: any) => (el.querySelector("table") ? "" : String(el.outerHTML)));
    if (!html) continue;
    out(`[result-diag] ----- html ${label} table#${i} begin -----`);
    out(redact(sanitizeHtml(html)));
    out(`[result-diag] ----- html ${label} table#${i} end -----`);
  }
}

/** 確認ダイアログは、辞退・申請・確定・取消・ログアウトに当たる文言なら断る。 */
function onDialog(d: Dialog): void {
  const message = d.message().trim();
  const accept = !NEVER_ACCEPT_DIALOG.test(message);
  log("dialog", `${accept ? "受け入れ" : "拒否"}: ${message.slice(0, 120)}`);
  void (accept ? d.accept() : d.dismiss());
}

async function openMenu(page: Page, name: string): Promise<void> {
  await clickLotteryMenu(page, name);
  await page.waitForLoadState("domcontentloaded").catch(() => undefined);
  await page.waitForTimeout(1500); // politeness
}

async function main(): Promise<void> {
  if (!SEAL_KEY) throw new Error("KOTO_DIAG_PUBKEY がない（オーナーの申込が出るため平文では動かさない）");
  const credentials = { userId: requireEnv("KOTO_USER_ID"), password: requireEnv("KOTO_PASSWORD") };
  redactTargets = [credentials.userId, credentials.password];
  const links = (process.env.KOTO_RESULT_LINKS ?? "")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  for (const name of links) assertMenuLink(name);

  const { browser, page } = await launchContextPage();
  page.on("dialog", onDialog);
  try {
    step("ログイン");
    try {
      await login(page, credentials);
    } catch (e) {
      log("login-error", e instanceof Error ? e.message.split("\n")[0] : String(e));
      process.exitCode = 1;
      return;
    }
    await dumpPage(page, "ログイン後");

    const targets = [APPLIED_LIST_LINK, ...links];
    for (const [i, name] of targets.entries()) {
      step(`メニュー ${i + 1}/${targets.length}`);
      try {
        await openMenu(page, name);
        await dumpPage(page, `メニュー: ${name}`);
      } catch (e) {
        log("menu-error", `${name}: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
        await dumpPage(page, `失敗時: ${name}`).catch(() => undefined);
        process.exitCode = 1;
      }
    }
  } finally {
    await browser.close();
    flushSealed();
  }
}

main().catch((e) => {
  console.error("[result-diag] fatal", e instanceof Error ? e.message.split("\n")[0] : e);
  flushSealed();
  process.exitCode = 1;
});
