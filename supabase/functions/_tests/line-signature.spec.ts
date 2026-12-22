import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyLineSignature } from "../_shared/line-signature.ts";

const SECRET = "test-channel-secret";

/** LINE が付ける署名（channel secret で HMAC-SHA256 → base64）を、別の実装（node:crypto）で作る。 */
function sign(body: string, secret = SECRET): string {
  return createHmac("sha256", secret).update(body, "utf8").digest("base64");
}

const BODY = JSON.stringify({
  destination: "Uxxxxxxxx",
  events: [{ type: "message", message: { type: "text", text: "ＯＫ　１、３" } }],
});

describe("verifyLineSignature", () => {
  it("正しい署名なら true（日本語を含む本文）", async () => {
    expect(await verifyLineSignature(BODY, sign(BODY), SECRET)).toBe(true);
  });

  it("空のイベント（LINE Developers の「検証」ボタン）でも署名が正しければ true", async () => {
    const body = JSON.stringify({ destination: "Uxxxxxxxx", events: [] });
    expect(await verifyLineSignature(body, sign(body), SECRET)).toBe(true);
  });

  it("署名が 1 文字違えば false", async () => {
    const sig = sign(BODY);
    const last = sig.at(-2) === "A" ? "B" : "A";
    const tampered = `${sig.slice(0, -2)}${last}${sig.slice(-1)}`;
    expect(await verifyLineSignature(BODY, tampered, SECRET)).toBe(false);
  });

  it("本文を 1 バイト変えたら false", async () => {
    const sig = sign(BODY);
    expect(await verifyLineSignature(`${BODY} `, sig, SECRET)).toBe(false);
  });

  it("別の secret で作った署名は false", async () => {
    expect(await verifyLineSignature(BODY, sign(BODY, "other-secret"), SECRET)).toBe(false);
  });

  it("署名がない・空なら false", async () => {
    expect(await verifyLineSignature(BODY, null, SECRET)).toBe(false);
    expect(await verifyLineSignature(BODY, "", SECRET)).toBe(false);
  });

  it("長さの違う署名は false", async () => {
    expect(await verifyLineSignature(BODY, `${sign(BODY)}AAAA`, SECRET)).toBe(false);
    expect(await verifyLineSignature(BODY, sign(BODY).slice(0, 10), SECRET)).toBe(false);
  });

  it("channel secret が空なら、署名が何であっても false（設定漏れで素通りさせない）", async () => {
    expect(await verifyLineSignature(BODY, sign(BODY, ""), "")).toBe(false);
  });
});
