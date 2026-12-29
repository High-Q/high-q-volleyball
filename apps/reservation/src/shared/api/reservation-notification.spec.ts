import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const supabaseMock = {
  auth: {
    getSession: vi.fn(),
  },
  functions: {
    invoke: vi.fn(),
  },
};

vi.mock("./supabase", () => ({
  getSupabase: () => supabaseMock,
}));

let consoleWarnSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  supabaseMock.auth.getSession.mockReset();
  supabaseMock.functions.invoke.mockReset();
  consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  consoleWarnSpy.mockRestore();
});

import { triggerReservationNotification } from "./reservation-notification";

const ID = "11111111-2222-3333-4444-555555555555";

function mockSession() {
  supabaseMock.auth.getSession.mockResolvedValue({
    data: { session: { access_token: "token-abc" } },
  });
}

describe("triggerReservationNotification", () => {
  it("happy path: { reservationId, eventType } payload で Edge Function を呼ぶ", async () => {
    mockSession();
    supabaseMock.functions.invoke.mockResolvedValue({
      data: { ok: true },
      error: null,
    });

    await triggerReservationNotification(ID, "confirmed");

    expect(supabaseMock.functions.invoke).toHaveBeenCalledTimes(1);
    expect(supabaseMock.functions.invoke).toHaveBeenCalledWith(
      "send-reservation-notification",
      { body: { reservationId: ID, eventType: "confirmed" } },
    );
    expect(consoleWarnSpy).not.toHaveBeenCalled();
  });

  it("セッション欠落時は invoke をスキップして warn を残す", async () => {
    supabaseMock.auth.getSession.mockResolvedValue({
      data: { session: null },
    });

    await triggerReservationNotification(ID, "cancelled");

    expect(supabaseMock.functions.invoke).not.toHaveBeenCalled();
    expect(consoleWarnSpy).toHaveBeenCalled();
  });

  it("invoke がエラーを返しても throw せず warn を残す", async () => {
    mockSession();
    supabaseMock.functions.invoke.mockResolvedValue({
      data: null,
      error: { message: "network failed" },
    });

    await expect(
      triggerReservationNotification(ID, "updated"),
    ).resolves.toBeUndefined();
    expect(consoleWarnSpy).toHaveBeenCalled();
  });

  it("invoke が throw しても外に伝搬させず warn を残す", async () => {
    mockSession();
    supabaseMock.functions.invoke.mockRejectedValue(new Error("boom"));

    await expect(
      triggerReservationNotification(ID, "confirmed"),
    ).resolves.toBeUndefined();
    expect(consoleWarnSpy).toHaveBeenCalled();
  });

  it("Edge Function が { ok: false } を返したとき warn を残すが throw しない", async () => {
    mockSession();
    supabaseMock.functions.invoke.mockResolvedValue({
      data: { ok: false, error: "mail-failed" },
      error: null,
    });

    await triggerReservationNotification(ID, "confirmed");
    expect(consoleWarnSpy).toHaveBeenCalled();
  });

  // CodeQL js/tainted-format-string (#425): 外部の値を console.* の第 1 引数
  // （書式文字列）に埋め込むと %o 等が解釈されて後続引数の表示が崩れる
  describe("書式指定子を含む値でも第 1 引数は固定の文言", () => {
    const TAINTED_ID = "abc%o";

    it("invoke エラー時: 値は文脈のオブジェクト、エラーはその後ろ", async () => {
      mockSession();
      const invokeError = { message: "network failed" };
      supabaseMock.functions.invoke.mockResolvedValue({
        data: null,
        error: invokeError,
      });

      await triggerReservationNotification(TAINTED_ID, "cancelled");

      expect(consoleWarnSpy).toHaveBeenCalledTimes(1);
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        "[reservation-notification] invoke failed (ignored)",
        { eventType: "cancelled", reservationId: TAINTED_ID },
        invokeError,
      );
    });

    it("{ ok: false } 時: エラーコードも文脈のオブジェクトに入る", async () => {
      mockSession();
      supabaseMock.functions.invoke.mockResolvedValue({
        data: { ok: false, error: "mail-failed" },
        error: null,
      });

      await triggerReservationNotification(TAINTED_ID, "confirmed");

      expect(consoleWarnSpy).toHaveBeenCalledTimes(1);
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        "[reservation-notification] edge function reported failure",
        {
          eventType: "confirmed",
          reservationId: TAINTED_ID,
          error: "mail-failed",
        },
      );
    });
  });
});
