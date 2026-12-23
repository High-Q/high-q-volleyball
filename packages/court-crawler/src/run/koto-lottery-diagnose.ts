/**
 * 【一時的な足場・#399 tasks 2.1 / 10.1】抽選の申込・取消の画面の診断。PR 前に消す（tasks 10.7）。
 * （#398 tasks 4.1 の足場を戻し、押してよい名前を決め打ちにした）
 *
 * ログイン後、`KOTO_LOTTERY_STEPS` の手順どおりに画面をたどり、各画面の見出し・
 * ボタン名・リンク名・選択肢・表の構造をログに出す。抽選画面は申込期間にしか
 * 開かないため、feature branch から既存 workflow を dispatch して実画面を確かめる。
 *
 * ⚠️ public repo の Actions ログは誰でも読める。出力からは氏名（「様」を含む文字列）・
 * 利用者番号・セッション ID 系の値を消し、HTML 全文は出さない（`html:` で指定した要素だけ）。
 * ⚠️ 申込を確定する操作はしない。link: / button: で押せるのは {@link ALLOWED_CLICK} に
 *    決め打ちした名前だけで、それ以外の名前は押す前に拒否する（確定系の名前は二重に拒否）。
 *    新しい画面で先へ進む名前が分かったら、確定・送信でないことを確かめてから足す。
 *
 * 手順の書き方（`;` 区切り）:
 *   link:名前 / button:名前      … 完全一致でクリック（押せるのは ALLOWED_CLICK の名前だけ）
 *   button@フォーム名:名前        … form[name=フォーム名] の中のボタン
 *   select:name=value            … select[name=name] で value を選ぶ
 *   check:n                      … n 番目（0 始まり）のチェックボックスをチェック
 *   radio:n                      … n 番目（0 始まり）のラジオボタンを選ぶ
 *   click:CSS セレクタ            … 要素をクリック（href の無い枠のセル等。確定系の名前なら拒否）
 *   html:CSS セレクタ             … その要素の outerHTML を伏せ字処理して出す
 *   dump:ラベル                   … その時点の画面を出す（手順ごとには出さない。実行時間 15 分の上限対策）
 *   wait:ms                      … 待つ
 *   fn:関数名                     … ページの関数のソースを出す（押す前に、送信するかどうかを読むため）
 *   owner:CSS セレクタ            … 要素が属する form（name・action・method）と onclick を出す（押さない）
 *   jsgrep:正規表現               … ページ内の script の本文から一致した前後 200 字を出す（押さずに動きを読むため）
 *   cancelconf:                  … 申込一覧（gml_s_c_list）の画面でだけ、最初の「取消」ボタンを押して取消の確認画面へ進む
 *                                  （OnCancel は確認画面へ移るだけ。取消の確定は押さない）
 *   grid:                        … 抽選申込 → 検索条件 → 検索 まで進める（#398 の openLotteryGrid。読み取りだけ）
 */
import { constants, createCipheriv, publicEncrypt, randomBytes } from "node:crypto";
import type { Page } from "playwright";
import { launchContextPage } from "./browser.js";
import { requireEnv } from "./env.js";
import { login, openLotteryGrid } from "../adapters/koto-sports/index.js";

/**
 * 押してはいけない名前（申込の確定・送信）。抽選の入口「抽選申込」や申込一覧の入口
 * 「抽選申込内容の確認と削除」は通す（確定ボタン「抽選申込」は assertClickable でボタンだけ拒否）。
 */
const FORBIDDEN_CLICK = /申込(む|する|確定|を確定)|申し込む|予約する|登録する|送信|確定|完了|^削除$/;

/**
 * link: / button: で押してよい名前（完全一致）。申込を確定しない画面遷移だけを、役割（リンク /
 * ボタン）ごとに置く。
 *
 * ⚠️ 申込内容確認の画面の**確定ボタンの名前は「抽選申込」**（画像 btn-takinou-tyusenmosikomi.gif・
 * 2026-12-22 に確認）。メニューの入口リンクと同じ名前なので、「抽選申込」はリンクだけに許し、
 * ボタンでは決して押さない。
 */
const ALLOWED_LINKS = new Set([
  "抽選申込", // メニューの入口（リンク）
  "抽選申込内容の確認と削除", // 申込一覧の入口（リンク。削除は押さない）
  "次へ", // 日送り
  "前へ",
]);
const ALLOWED_BUTTONS = new Set([
  "検索",
  "次へ", // 抽選申込状況 → 最大利用区分選択 → 最小利用区分選択（onConfirmation は遷移・表示だけ）
  "前へ戻る",
  // 最小利用区分選択の「内容確認へ」。checkedOkButton が gml_c_info_conf（内容の確認画面）へ
  // 送るだけで、申込は確定しない（2026-12-22 に関数のソースで確認）。
  "内容確認へ",
]);

function assertClickable(role: "link" | "button", name: string): void {
  if (FORBIDDEN_CLICK.test(name)) throw new Error(`確定系の操作は押さない: ${name}`);
  if (role === "button" && name === "抽選申込") {
    throw new Error("ボタンの「抽選申込」は申込の確定なので押さない");
  }
  const allowed = role === "link" ? ALLOWED_LINKS : ALLOWED_BUTTONS;
  // 部分一致（末尾 `*`）は、名前に「次へ」等を含む確定ボタンまで当たりうるので使わない。
  if (name.endsWith("*") || !allowed.has(name)) {
    throw new Error(`押してよい${role === "link" ? "リンク" : "ボタン"}の名前に入っていない: ${name}`);
  }
}

/** 値を出さない input の name（セッション・利用者・認証）。 */
const SECRET_INPUT = /sess|riyosha|user|pass|token|login/i;

let redactTargets: string[] = [];

function redact(text: string): string {
  let out = text;
  for (const s of redactTargets) if (s) out = out.split(s).join("[伏せ字]");
  // セッション ID は URL や onclick の中（`g_sessionid=...`）にも埋め込まれる。どこに出ても伏せる。
  out = out.replace(/(sess(?:ion)?_?id=)[^&'"\s)]+/gi, "$1***");
  // 氏名は「〇〇 様」の形で出る想定。様を含む短い語は丸ごと伏せる。
  out = out.replace(/[^\s"'<>]{0,20}\s*様/g, "[名前]");
  return out;
}

/**
 * 暗号化して出すための公開鍵（KOTO_DIAG_PUBKEY・PEM）。ある場合は診断の出力を全部ためておき、
 * 最後に 1 行の暗号文（RSA-OAEP で包んだ AES-256-GCM）だけをログに出す。申込一覧のように
 * オーナーの申込（日付・施設・申込番号）が出る画面を、public なログに平文で出さないため。
 * 秘密鍵はオーナーの手元にだけあり、リポジトリにも Secrets にも置かない。
 */
const SEAL_KEY = (() => {
  const raw = process.env.KOTO_DIAG_PUBKEY?.trim() || "";
  // workflow の入力は 1 行なので base64 で渡す。PEM そのままでも受け付ける。
  return raw && !raw.startsWith("-----BEGIN") ? Buffer.from(raw, "base64").toString("utf8") : raw;
})();
const sealed: string[] = [];

function out(line: string): void {
  if (SEAL_KEY) sealed.push(line);
  else console.log(line);
}

function flushSealed(): void {
  if (!SEAL_KEY || sealed.length === 0) return;
  const key = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(sealed.join("\n"), "utf8"), cipher.final()]);
  const k = publicEncrypt({ key: SEAL_KEY, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, key);
  const blob = { k: k.toString("base64"), iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: data.toString("base64") };
  console.log(`[lottery-diag] sealed: ${Buffer.from(JSON.stringify(blob)).toString("base64")}`);
  sealed.length = 0;
}

function log(label: string, value: unknown): void {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  out(`[lottery-diag] ${label}: ${redact(text)}`);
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
  // 入力欄は名前・種類・ラベル・必須・最大長・値が入っているかだけを出す（値そのものは出さない。
  // 氏名・電話番号などが最初から入っていることがあるため）。
  const inputs = [...document.querySelectorAll("input:not([type]),input[type=text],input[type=number],input[type=tel],input[type=email],textarea")]
    .filter(visible).map((e) => {
      const tr = e.closest("tr");
      const th = tr ? tr.querySelector("th") : null;
      const label = e.id ? document.querySelector('label[for="' + e.id + '"]') : null;
      return (e.form ? e.form.getAttribute("name") + ":" : "") + e.tagName.toLowerCase() + "[" + (e.getAttribute("type") || "") + "]{" +
        e.getAttribute("name") + "} " + short(label ? label.textContent : (th ? th.textContent : ""), 30) +
        (e.required ? " 必須" : "") + (e.maxLength > 0 ? " max=" + e.maxLength : "") + (e.value ? " (値あり)" : " (空)");
    }).slice(0, 40);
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
  return { title: document.title, url: location.origin + location.pathname, headings, buttons, links, selects, checks, inputs, tables };
})()`;

async function dumpPage(page: Page, label: string): Promise<void> {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  const info = (await page.evaluate(COLLECT_SCRIPT)) as Record<string, unknown>;
  out(`[lottery-diag] ===== ${label} =====`);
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
    out(`[lottery-diag] ----- html ${selector} #${i} begin -----`);
    out(redact(sanitizeHtml(html)));
    out(`[lottery-diag] ----- html ${selector} #${i} end -----`);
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
  if (kind === "fn") {
    if (!/^[A-Za-z_$][\w$]*$/.test(arg)) throw new Error(`関数名ではない: ${arg}`);
    const src = (await page.evaluate(`String(window[${JSON.stringify(arg)}])`)) as string;
    out(`[lottery-diag] ----- fn ${arg} begin -----`);
    out(redact(src.slice(0, 6000)));
    out(`[lottery-diag] ----- fn ${arg} end -----`);
    return;
  }
  if (kind === "owner") {
    const els = page.locator(arg);
    const n = await els.count();
    log("owner-count", `${arg} → ${n}`);
    for (let i = 0; i < Math.min(n, 5); i++) {
      const info = await els.nth(i).evaluate((e: any) => ({
        tag: String(e.tagName).toLowerCase(),
        title: e.getAttribute("title"),
        text: String(e.textContent ?? "").trim().slice(0, 40),
        href: e.getAttribute("href"),
        onclick: e.getAttribute("onclick"),
        form: e.form
          ? { name: e.form.getAttribute("name"), action: e.form.getAttribute("action"), method: e.form.getAttribute("method") }
          : null,
      }));
      log("owner", info);
    }
    return;
  }
  if (kind === "jsgrep") {
    const hits = (await page.evaluate(
      `(() => { const re = new RegExp(${JSON.stringify(`[\\s\\S]{0,200}(?:${arg})[\\s\\S]{0,200}`)}, "g");
        return [...document.scripts].map((s) => s.text || "").join("\\n/* ---- */\\n").match(re) || []; })()`,
    )) as string[];
    log("jsgrep-count", `${arg} → ${hits.length}`);
    for (const h of hits.slice(0, 8)) {
      out("[lottery-diag] ----- jsgrep hit -----");
      out(redact(h));
    }
    return;
  }
  if (kind === "cancelconf") {
    // 取消の確定ボタンも「取消」という名前かもしれないので、申込一覧の画面であることを URL で
    // 確かめてから、一覧の行の「取消」（input[type=button][value=取消]・OnCancel）だけを押す。
    if (!/\/gml_s_c_list$/.test(new URL(page.url()).pathname)) {
      throw new Error("cancelconf: は申込一覧の画面でだけ使う");
    }
    const button = page.locator('table.reservation input[type="button"][value="取消"][onclick^="OnCancel("]').first();
    if ((await button.count()) === 0) throw new Error("申込一覧に取消ボタンがない");
    await button.click();
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.waitForTimeout(1000); // politeness
    return;
  }
  if (kind === "grid") {
    await openLotteryGrid(page);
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
  if (kind === "radio") {
    await page.getByRole("radio").nth(Number(arg)).check();
    return;
  }
  if (kind === "click") {
    // 抽選の枠のセル（href の無い `<a class="number">応募数/枠数</a>`。onmousedown で選択）
    // だけを押す手順。ボタン・送信系・href のあるリンクは link: / button: の決め打ちを
    // 通すため、ここでは押さない（input の名前は value にあり innerText では読めないので、
    // 要素の種類と中身の形で判定する）。
    const el = page.locator(arg).first();
    // 最大利用区分選択の「O」（全面 / 半面。form の外の input[type=image] で、onclickbutton が
    // 選択の表示を切り替えるだけ。form の外なので押しても送信されない）も押してよい。
    const target = await el.evaluate((e: any) => ({
      tag: String(e.tagName).toLowerCase(),
      href: e.getAttribute("href") !== null,
      text: String(e.textContent ?? "").trim(),
      saidaiO: e.tagName === "INPUT" && e.type === "image" && e.title === "O" && !e.form,
    }));
    if (target.saidaiO) {
      await el.click();
      await page.waitForTimeout(1000); // politeness
      return;
    }
    if (target.tag !== "a" || target.href || !/^\d+\/\d+$/.test(target.text)) {
      throw new Error(`click: で押せるのは抽選の枠のセルだけ: ${target.tag} |${target.text.slice(0, 20)}|`);
    }
    await el.click();
    await page.waitForTimeout(1000); // politeness
    return;
  }
  if (kind === "link" || kind.startsWith("button")) {
    const [role, form] = kind.split("@") as ["link" | "button", string | undefined];
    assertClickable(role, arg);
    const { name, exact } = byName(arg);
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
    flushSealed();
  }
}

main().catch((e) => {
  console.error("[lottery-diag] fatal", e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
