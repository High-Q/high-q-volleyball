// LINE Messaging API の webhook 署名（X-Line-Signature）の検証（Issue #399）
//
// LINE は受け取った本文そのもの（バイト列）を channel secret で HMAC-SHA256 にかけ、
// base64 にした値を X-Line-Signature に付けて送ってくる。本文を JSON として読み直す前に、
// 受け取った文字列のまま検証する（読み直すと空白やキー順が変わり、署名が合わなくなる）。
//
// Web Crypto だけを使うので、Edge Function（Deno）と vitest（Node）の両方で動く。
// 参照: https://developers.line.biz/ja/reference/messaging-api/#signature-validation

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

/** 長さの違いも含め、一致するまでの時間で中身が分からない比べ方をする。 */
function timingSafeEqual(a: string, b: string): boolean {
  const length = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < length; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/**
 * 受け取った本文と X-Line-Signature が、channel secret で一致するか。
 * 署名がない・空、または channel secret が空（設定漏れ）のときは常に false。
 */
export async function verifyLineSignature(
  body: string,
  signature: string | null,
  channelSecret: string,
): Promise<boolean> {
  if (!signature || !channelSecret) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(channelSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(body)));
  return timingSafeEqual(toBase64(mac), signature);
}
