// LINE Messaging API の webhook 本文から、オーナーの 1:1 トークのテキストだけを取り出す（Issue #399）
//
// 署名を検証したあとに呼ぶ。オーナー以外の送り主・グループ・スタンプ・友だち追加などは
// 黙って捨てる（返事をしない。仕組みの存在を他の人に知らせないため）。
// 形の崩れた本文でも例外を投げず 0 件を返す（webhook は常に 200 を返す設計のため）。
// 参照: https://developers.line.biz/ja/reference/messaging-api/#webhook-event-objects

export interface OwnerText {
  /** 返信の本文（そのまま。ならしは返信の解釈で行う）。 */
  text: string;
  /** LINE の reply API に使うトークン。 */
  replyToken: string;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

export function extractOwnerTexts(rawBody: string, ownerUserId: string): OwnerText[] {
  if (!ownerUserId) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return [];
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.events)) return [];

  const out: OwnerText[] = [];
  for (const ev of parsed.events) {
    if (!isRecord(ev) || ev.type !== "message") continue;
    const source = ev.source;
    const message = ev.message;
    if (!isRecord(source) || source.type !== "user" || source.userId !== ownerUserId) continue;
    if (!isRecord(message) || message.type !== "text" || typeof message.text !== "string") continue;
    if (typeof ev.replyToken !== "string" || !ev.replyToken) continue;
    out.push({ text: message.text, replyToken: ev.replyToken });
  }
  return out;
}
