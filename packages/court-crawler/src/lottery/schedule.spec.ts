import { describe, it, expect } from "vitest";
import {
  isLastDayOfMonthJst,
  lastDayOfMonthJst,
  lotteryApplyDeadline,
  lotteryReplyDeadline,
  lotteryResultDeadline,
  lotteryResultRunKind,
  lotteryResultTargetMonth,
  lotteryRunKind,
  lotteryTargetMonth,
  toJstYmd,
} from "./schedule.js";

describe("toJstYmd", () => {
  it("UTC では前日でも JST の暦日を返す", () => {
    // 2026-12-31 20:05 JST = 2026-12-31 11:05 UTC
    expect(toJstYmd(new Date("2026-12-31T11:05:00Z"))).toEqual({
      year: 2026,
      month: 12,
      day: 31,
    });
    // 2027-01-01 08:00 JST = 2026-12-31 23:00 UTC
    expect(toJstYmd(new Date("2026-12-31T23:00:00Z"))).toEqual({
      year: 2027,
      month: 1,
      day: 1,
    });
  });
});

describe("isLastDayOfMonthJst", () => {
  it("JST の末日 20:05（UTC 11:05）は末日", () => {
    expect(isLastDayOfMonthJst(new Date("2026-12-31T11:05:00Z"))).toBe(true);
    expect(isLastDayOfMonthJst(new Date("2026-11-30T11:05:00Z"))).toBe(true);
  });

  it("末日でない 28〜30 日は false", () => {
    expect(isLastDayOfMonthJst(new Date("2026-12-28T11:05:00Z"))).toBe(false);
    expect(isLastDayOfMonthJst(new Date("2026-12-30T11:05:00Z"))).toBe(false);
  });

  it("2 月末（平年は 28 日、うるう年は 29 日）", () => {
    expect(isLastDayOfMonthJst(new Date("2027-02-28T11:05:00Z"))).toBe(true);
    expect(isLastDayOfMonthJst(new Date("2028-02-28T11:05:00Z"))).toBe(false);
    expect(isLastDayOfMonthJst(new Date("2028-02-29T11:05:00Z"))).toBe(true);
  });

  it("UTC では末日でも JST では翌月 1 日なら false", () => {
    // 2026-11-30 23:00 UTC = 2026-12-01 08:00 JST
    expect(isLastDayOfMonthJst(new Date("2026-11-30T23:00:00Z"))).toBe(false);
  });
});

describe("lotteryTargetMonth", () => {
  it("JST の今月 + 4 か月", () => {
    expect(lotteryTargetMonth(new Date("2026-12-31T11:05:00Z"))).toEqual({
      year: 2027,
      month: 4,
    });
    expect(lotteryTargetMonth(new Date("2026-08-31T11:05:00Z"))).toEqual({
      year: 2026,
      month: 12,
    });
  });

  it("年をまたぐ（9 月 → 翌年 1 月）", () => {
    expect(lotteryTargetMonth(new Date("2027-09-30T11:05:00Z"))).toEqual({
      year: 2028,
      month: 1,
    });
  });
});

describe("lastDayOfMonthJst", () => {
  it("JST の今月の末日（申込の締切日）を返す", () => {
    expect(lastDayOfMonthJst(new Date("2026-12-22T06:00:00+09:00"))).toEqual({ month: 12, day: 31 });
    expect(lastDayOfMonthJst(new Date("2026-11-20T09:00:00+09:00"))).toEqual({ month: 11, day: 30 });
    expect(lastDayOfMonthJst(new Date("2028-02-20T09:00:00+09:00"))).toEqual({ month: 2, day: 29 });
    expect(lastDayOfMonthJst(new Date("2027-02-20T09:00:00+09:00"))).toEqual({ month: 2, day: 28 });
  });

  it("UTC ではまだ前月でも JST の月で判定する", () => {
    // JST 2027-01-01 05:00 = UTC 2026-12-31 20:00
    expect(lastDayOfMonthJst(new Date("2026-12-31T20:00:00Z"))).toEqual({ month: 1, day: 31 });
  });
});

describe("lotteryRunKind", () => {
  it("末日の前日 20:05 JST（UTC 11:05）は eve、末日は final", () => {
    expect(lotteryRunKind(new Date("2026-12-30T11:05:00Z"))).toBe("eve");
    expect(lotteryRunKind(new Date("2026-12-31T11:05:00Z"))).toBe("final");
  });

  it("30 日の月は 29 日が eve・30 日が final", () => {
    expect(lotteryRunKind(new Date("2026-11-29T11:05:00Z"))).toBe("eve");
    expect(lotteryRunKind(new Date("2026-11-30T11:05:00Z"))).toBe("final");
  });

  it("2 月（平年）は 27 日が eve・28 日が final", () => {
    expect(lotteryRunKind(new Date("2027-02-27T11:05:00Z"))).toBe("eve");
    expect(lotteryRunKind(new Date("2027-02-28T11:05:00Z"))).toBe("final");
  });

  it("2 月（うるう年）は 28 日が eve・29 日が final", () => {
    expect(lotteryRunKind(new Date("2028-02-28T11:05:00Z"))).toBe("eve");
    expect(lotteryRunKind(new Date("2028-02-29T11:05:00Z"))).toBe("final");
  });

  it("前日でも末日でもなければ null（27 日の起動で 31 日の月など）", () => {
    expect(lotteryRunKind(new Date("2026-12-27T11:05:00Z"))).toBeNull();
    expect(lotteryRunKind(new Date("2026-12-29T11:05:00Z"))).toBeNull();
  });

  it("JST 22:35（UTC 13:35）の再通知の時刻でも末日を正しく判定する", () => {
    expect(lotteryRunKind(new Date("2026-12-31T13:35:00Z"))).toBe("final");
  });
});

describe("lotteryReplyDeadline / lotteryApplyDeadline", () => {
  it("返信の期限は今月末日の 23:30 JST、申込の締切は 24:00 JST", () => {
    const now = new Date("2026-12-30T11:05:00Z");
    expect(lotteryReplyDeadline(now).toISOString()).toBe("2026-12-31T14:30:00.000Z");
    expect(lotteryApplyDeadline(now).toISOString()).toBe("2026-12-31T15:00:00.000Z");
  });

  it("30 日の月・2 月でも末日で計算する", () => {
    expect(lotteryReplyDeadline(new Date("2026-11-29T11:05:00Z")).toISOString()).toBe(
      "2026-11-30T14:30:00.000Z",
    );
    expect(lotteryApplyDeadline(new Date("2028-02-10T00:00:00Z")).toISOString()).toBe(
      "2028-02-29T15:00:00.000Z",
    );
  });

  it("UTC では前日になる JST の早朝でも、JST の今月で計算する", () => {
    // 2027-01-01 08:00 JST = 2026-12-31 23:00 UTC → 1 月末
    expect(lotteryApplyDeadline(new Date("2026-12-31T23:00:00Z")).toISOString()).toBe(
      "2027-01-31T15:00:00.000Z",
    );
  });
});

/** JST の y-m-d 8:05（pg_cron の当選確認の起動時刻）。UTC では前の日の 23:05。 */
function jst0805(y: number, m: number, d: number): Date {
  return new Date(Date.UTC(y, m - 1, d, 8, 5) - 9 * 60 * 60 * 1000);
}

describe("lotteryResultRunKind", () => {
  it("1 月は 4 日が初日・6 日が前日・2 日は何もしない", () => {
    expect(lotteryResultRunKind(jst0805(2027, 1, 2))).toBeNull();
    expect(lotteryResultRunKind(jst0805(2027, 1, 4))).toBe("first");
    expect(lotteryResultRunKind(jst0805(2027, 1, 6))).toBe("eve");
  });

  it("2〜12 月は 2 日が初日・6 日が前日・4 日は何もしない", () => {
    expect(lotteryResultRunKind(jst0805(2027, 2, 2))).toBe("first");
    expect(lotteryResultRunKind(jst0805(2027, 2, 4))).toBeNull();
    expect(lotteryResultRunKind(jst0805(2027, 2, 6))).toBe("eve");
    expect(lotteryResultRunKind(jst0805(2027, 12, 2))).toBe("first");
    expect(lotteryResultRunKind(jst0805(2027, 12, 6))).toBe("eve");
  });

  it("期間の最終日（7 日）やほかの日は何もしない", () => {
    expect(lotteryResultRunKind(jst0805(2027, 1, 7))).toBeNull();
    expect(lotteryResultRunKind(jst0805(2027, 3, 1))).toBeNull();
    expect(lotteryResultRunKind(jst0805(2027, 3, 3))).toBeNull();
    expect(lotteryResultRunKind(jst0805(2027, 3, 5))).toBeNull();
  });

  it("UTC では前の日の 23:05 でも JST の日付で判定する", () => {
    // 2027-02-02 08:05 JST = 2027-02-01 23:05 UTC
    expect(lotteryResultRunKind(new Date("2027-02-01T23:05:00Z"))).toBe("first");
    // 2027-01-04 08:05 JST = 2027-01-03 23:05 UTC
    expect(lotteryResultRunKind(new Date("2027-01-03T23:05:00Z"))).toBe("first");
  });
});

describe("lotteryResultTargetMonth", () => {
  it("JST の今月の 3 か月後", () => {
    expect(lotteryResultTargetMonth(jst0805(2027, 1, 4))).toEqual({ year: 2027, month: 4 });
    expect(lotteryResultTargetMonth(jst0805(2027, 2, 2))).toEqual({ year: 2027, month: 5 });
  });

  it("10〜12 月は翌年の月", () => {
    expect(lotteryResultTargetMonth(jst0805(2027, 10, 2))).toEqual({ year: 2028, month: 1 });
    expect(lotteryResultTargetMonth(jst0805(2027, 12, 6))).toEqual({ year: 2028, month: 3 });
  });

  it("UTC では前月の末日でも JST の月で決める", () => {
    // UTC 2027-01-31 23:05 = JST 2027-02-01 08:05
    expect(lotteryResultTargetMonth(new Date("2027-01-31T23:05:00Z"))).toEqual({ year: 2027, month: 5 });
  });
});

describe("lotteryResultDeadline", () => {
  it("今月の 7 日 24:00 JST（= 8 日 0:00 JST = 7 日 15:00 UTC）", () => {
    expect(lotteryResultDeadline(jst0805(2027, 1, 4)).toISOString()).toBe("2027-01-07T15:00:00.000Z");
    expect(lotteryResultDeadline(jst0805(2027, 2, 6)).toISOString()).toBe("2027-02-07T15:00:00.000Z");
  });
});
