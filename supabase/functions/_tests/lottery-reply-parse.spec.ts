import { describe, expect, it } from "vitest";
import { parseLotteryReply } from "../_shared/lottery-reply.ts";

describe("parseLotteryReply", () => {
  it.each(["OK", "ok", "Ok", "ＯＫ", "ｏｋ", "  OK  "])("「%s」はおすすめを申し込む承認", (text) => {
    expect(parseLotteryReply(text)).toEqual({ kind: "recommended" });
  });

  it.each(["NG", "ng", "ＮＧ", " ng "])("「%s」は申し込まない", (text) => {
    expect(parseLotteryReply(text)).toEqual({ kind: "decline" });
  });

  it.each([
    ["1,3", [1, 3]],
    ["1、3", [1, 3]],
    ["１　３", [1, 3]],
    ["1 , 3", [1, 3]],
    ["１，３", [1, 3]],
    ["12", [12]],
    ["3,1", [3, 1]],
  ])("「%s」は番号 %j で選ぶ承認", (text, numbers) => {
    expect(parseLotteryReply(text)).toEqual({ kind: "numbers", numbers });
  });

  it("重複した番号は 1 つにまとめる", () => {
    expect(parseLotteryReply("3,3")).toEqual({ kind: "numbers", numbers: [3] });
  });

  it("3 件以上は too_many", () => {
    expect(parseLotteryReply("1,2,3")).toEqual({ kind: "too_many", count: 3 });
  });

  it("重複をまとめて 2 件以下なら受け付ける", () => {
    expect(parseLotteryReply("1,1,2")).toEqual({ kind: "numbers", numbers: [1, 2] });
  });

  it("0 も番号として読む（一覧にあるかは判断のときに確かめる）", () => {
    expect(parseLotteryReply("0")).toEqual({ kind: "numbers", numbers: [0] });
  });

  it.each(["よろしく", "", "   ", "OKです", "1,", ",1", "1-3", "1.5", "NG!", "-1"])(
    "「%s」は unknown",
    (text) => {
      expect(parseLotteryReply(text)).toEqual({ kind: "unknown" });
    },
  );
});
