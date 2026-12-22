import { describe, expect, it } from "vitest";
import { extractOwnerTexts } from "../_shared/line-webhook.ts";

const OWNER = "Uowner0000000000000000000000000000";
const OTHER = "Uother0000000000000000000000000000";

function textEvent(userId: string, text: string, replyToken = "rt-1") {
  return {
    type: "message",
    replyToken,
    source: { type: "user", userId },
    message: { type: "text", id: "1", text },
  };
}

function body(events: unknown[]): string {
  return JSON.stringify({ destination: "Ubot", events });
}

describe("extractOwnerTexts", () => {
  it("オーナーのテキストメッセージを取り出す", () => {
    expect(extractOwnerTexts(body([textEvent(OWNER, "OK")]), OWNER)).toEqual([
      { text: "OK", replyToken: "rt-1" },
    ]);
  });

  it("オーナー以外の送り主は除く", () => {
    expect(extractOwnerTexts(body([textEvent(OTHER, "OK")]), OWNER)).toEqual([]);
  });

  it("スタンプ（テキスト以外のメッセージ）は除く", () => {
    const sticker = {
      type: "message",
      replyToken: "rt-1",
      source: { type: "user", userId: OWNER },
      message: { type: "sticker", id: "1", packageId: "1", stickerId: "1" },
    };
    expect(extractOwnerTexts(body([sticker]), OWNER)).toEqual([]);
  });

  it("友だち追加（follow）などメッセージ以外のイベントは除く", () => {
    const follow = { type: "follow", replyToken: "rt-1", source: { type: "user", userId: OWNER } };
    expect(extractOwnerTexts(body([follow]), OWNER)).toEqual([]);
  });

  it("グループからのメッセージは、送り主がオーナーでも除く（1:1 トークだけを受ける）", () => {
    const inGroup = {
      ...textEvent(OWNER, "OK"),
      source: { type: "group", groupId: "Cgroup", userId: OWNER },
    };
    expect(extractOwnerTexts(body([inGroup]), OWNER)).toEqual([]);
  });

  it("複数のイベントから、オーナーのテキストだけを順に取り出す", () => {
    const events = [
      textEvent(OWNER, "1,3", "rt-1"),
      textEvent(OTHER, "OK", "rt-2"),
      textEvent(OWNER, "NG", "rt-3"),
    ];
    expect(extractOwnerTexts(body(events), OWNER)).toEqual([
      { text: "1,3", replyToken: "rt-1" },
      { text: "NG", replyToken: "rt-3" },
    ]);
  });

  it("返事に使う replyToken がないイベントは除く", () => {
    const noToken = { ...textEvent(OWNER, "OK"), replyToken: undefined };
    expect(extractOwnerTexts(body([noToken]), OWNER)).toEqual([]);
  });

  it("空のイベント（「検証」ボタン）は 0 件", () => {
    expect(extractOwnerTexts(body([]), OWNER)).toEqual([]);
  });

  it("形の崩れた本文は 0 件（例外を投げない）", () => {
    expect(extractOwnerTexts("{not json", OWNER)).toEqual([]);
    expect(extractOwnerTexts(JSON.stringify({ events: "x" }), OWNER)).toEqual([]);
    expect(extractOwnerTexts(JSON.stringify(null), OWNER)).toEqual([]);
    expect(extractOwnerTexts(body([null, 1, "x"]), OWNER)).toEqual([]);
  });

  it("オーナーの userId が空（設定漏れ）なら 0 件", () => {
    expect(extractOwnerTexts(body([textEvent("", "OK")]), "")).toEqual([]);
  });
});
