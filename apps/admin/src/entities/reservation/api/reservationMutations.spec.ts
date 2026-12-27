import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReservationId } from "@high-q/shared";

const builderResult = {
  error: null as unknown,
  data: [{ id: "x" }] as unknown[] | null,
};

let updatePayload: Record<string, unknown> | null = null;
let eqCalls: Array<[string, unknown]> = [];
let isCalls: Array<[string, unknown]> = [];

function makeBuilder() {
  const builder: Record<string, unknown> = {
    update: vi.fn().mockImplementation((payload: Record<string, unknown>) => {
      updatePayload = payload;
      return builder;
    }),
    eq: vi.fn().mockImplementation((col: string, val: unknown) => {
      eqCalls.push([col, val]);
      return builder;
    }),
    is: vi.fn().mockImplementation((col: string, val: unknown) => {
      isCalls.push([col, val]);
      return builder;
    }),
    select: vi.fn().mockImplementation(async () => ({
      error: builderResult.error,
      data: builderResult.data,
    })),
  };
  return builder;
}

let currentBuilder = makeBuilder();
const fromMock = vi.fn();
const rpcMock = vi.fn();

const supabaseClient = { from: fromMock, rpc: rpcMock };

vi.mock("@/shared/api/supabase", () => ({
  getSupabase: () => supabaseClient,
}));

const promotionMock = { triggerWaitlistPromotion: vi.fn() };
vi.mock("@/shared/api/waitlist-promotion", () => ({
  triggerWaitlistPromotion: (...args: unknown[]) =>
    promotionMock.triggerWaitlistPromotion(...args),
}));

beforeEach(() => {
  vi.clearAllMocks();
  currentBuilder = makeBuilder();
  fromMock.mockReturnValue(currentBuilder);
  rpcMock.mockResolvedValue({ data: 1, error: null });
  builderResult.error = null;
  builderResult.data = [{ id: "x" }];
  updatePayload = null;
  eqCalls = [];
  isCalls = [];
});

const RID = "00000000-0000-0000-0000-00000000a001" as unknown as ReservationId;

describe("toggleCheckin (#418 権限つき関数)", () => {
  it("未 → 済: admin_set_reservation_checkin を p_checked_in=true で呼ぶ", async () => {
    const { toggleCheckin } = await import("./reservationMutations");

    const result = await toggleCheckin(RID, false);

    expect(rpcMock).toHaveBeenCalledWith("admin_set_reservation_checkin", {
      p_reservation_id: RID,
      p_checked_in: true,
    });
    expect(fromMock).not.toHaveBeenCalled();
    expect(result.ok).toBe(true);
  });

  it("済 → 未: admin_set_reservation_checkin を p_checked_in=false で呼ぶ", async () => {
    const { toggleCheckin } = await import("./reservationMutations");

    await toggleCheckin(RID, true);

    expect(rpcMock).toHaveBeenCalledWith("admin_set_reservation_checkin", {
      p_reservation_id: RID,
      p_checked_in: false,
    });
  });

  it("更新件数 0 (条件不一致) で ALREADY_UPDATED を返す", async () => {
    rpcMock.mockResolvedValue({ data: 0, error: null });
    const { toggleCheckin } = await import("./reservationMutations");

    const result = await toggleCheckin(RID, false);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("ALREADY_UPDATED");
    }
  });

  it("network error で NETWORK_ERROR を返す", async () => {
    rpcMock.mockImplementationOnce(() => {
      throw new TypeError("Failed to fetch");
    });
    const { toggleCheckin } = await import("./reservationMutations");

    const result = await toggleCheckin(RID, false);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("NETWORK_ERROR");
    }
  });

  it("権限エラー (42501) で PERMISSION_DENIED を返す", async () => {
    rpcMock.mockResolvedValue({
      data: null,
      error: { code: "42501", message: "permission denied: reservations.checkin" },
    });
    const { toggleCheckin } = await import("./reservationMutations");

    const result = await toggleCheckin(RID, false);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("PERMISSION_DENIED");
    }
  });
});

describe("updateGuestCount (#418 権限つき関数)", () => {
  it("admin_set_reservation_guest_count を nextCount で呼ぶ", async () => {
    const { updateGuestCount } = await import("./reservationMutations");

    const result = await updateGuestCount(RID, 2);

    expect(rpcMock).toHaveBeenCalledWith("admin_set_reservation_guest_count", {
      p_reservation_id: RID,
      p_guest_count: 2,
    });
    expect(fromMock).not.toHaveBeenCalled();
    expect(result.ok).toBe(true);
  });

  it("nextCount=0 でも呼ぶ", async () => {
    const { updateGuestCount } = await import("./reservationMutations");

    const result = await updateGuestCount(RID, 0);

    expect(rpcMock).toHaveBeenCalledWith("admin_set_reservation_guest_count", {
      p_reservation_id: RID,
      p_guest_count: 0,
    });
    expect(result.ok).toBe(true);
  });

  it("負数は SERVER_ERROR で client side 拒否", async () => {
    const { updateGuestCount } = await import("./reservationMutations");
    const result = await updateGuestCount(RID, -1);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("SERVER_ERROR");
      expect(result.error.message).toMatch(/out of range/);
    }
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("6 以上は SERVER_ERROR で client side 拒否", async () => {
    const { updateGuestCount } = await import("./reservationMutations");
    const result = await updateGuestCount(RID, 6);
    expect(result.ok).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("network error で NETWORK_ERROR を返す", async () => {
    rpcMock.mockImplementationOnce(() => {
      throw new TypeError("Failed to fetch");
    });
    const { updateGuestCount } = await import("./reservationMutations");
    const result = await updateGuestCount(RID, 2);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("NETWORK_ERROR");
    }
  });

  it("権限エラー (42501) で PERMISSION_DENIED を返す", async () => {
    rpcMock.mockResolvedValue({
      data: null,
      error: { code: "42501", message: "permission denied" },
    });
    const { updateGuestCount } = await import("./reservationMutations");
    const result = await updateGuestCount(RID, 2);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("PERMISSION_DENIED");
    }
  });
});

describe("cancelByAdmin", () => {
  it("status='cancelled' で UPDATE する", async () => {
    const { cancelByAdmin } = await import("./reservationMutations");

    await cancelByAdmin(RID);

    expect(updatePayload).toEqual({ status: "cancelled" });
    expect(eqCalls).toContainEqual(["id", RID]);
  });

  it("成功時に ok を返し、当該 event_id で繰り上げを起動する", async () => {
    // 実装は .update().eq().select("event_id") の chain。select が終端 (await)。
    const selectMock = vi.fn().mockImplementation(async () => ({
      error: null,
      data: [{ event_id: "ev-1" }],
    }));
    fromMock.mockReturnValueOnce({
      update: vi
        .fn()
        .mockReturnValue({ eq: vi.fn().mockReturnValue({ select: selectMock }) }),
    });
    const { cancelByAdmin } = await import("./reservationMutations");

    const result = await cancelByAdmin(RID);

    expect(result.ok).toBe(true);
    expect(promotionMock.triggerWaitlistPromotion).toHaveBeenCalledWith("ev-1");
  });

  it("network error で NETWORK_ERROR を返す", async () => {
    fromMock.mockImplementationOnce(() => {
      throw new TypeError("Failed to fetch");
    });
    const { cancelByAdmin } = await import("./reservationMutations");

    const result = await cancelByAdmin(RID);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("NETWORK_ERROR");
    }
  });

  it("RLS 拒否で PERMISSION_DENIED を返す", async () => {
    const selectMock = vi.fn().mockImplementation(async () => ({
      error: { code: "42501", message: "permission denied" },
      data: null,
    }));
    fromMock.mockReturnValueOnce({
      update: vi
        .fn()
        .mockReturnValue({ eq: vi.fn().mockReturnValue({ select: selectMock }) }),
    });
    const { cancelByAdmin } = await import("./reservationMutations");

    const result = await cancelByAdmin(RID);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("PERMISSION_DENIED");
    }
  });
});
