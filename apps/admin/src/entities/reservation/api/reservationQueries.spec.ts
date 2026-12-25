import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EventId } from "@high-q/shared";

const builderResult = {
  data: null as unknown,
  error: null as unknown,
};

function makeBuilder() {
  return {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockImplementation(async () => ({
      data: builderResult.data,
      error: builderResult.error,
    })),
  };
}

let currentBuilder = makeBuilder();
const rpcMock = vi.fn();

const supabaseClient = { rpc: rpcMock };

vi.mock("@/shared/api/supabase", () => ({
  getSupabase: () => supabaseClient,
}));

beforeEach(() => {
  vi.clearAllMocks();
  currentBuilder = makeBuilder();
  rpcMock.mockReturnValue(currentBuilder);
  builderResult.data = [];
  builderResult.error = null;
});

const EVENT_ID = "00000000-0000-0000-0000-000000000001" as unknown as EventId;

describe("getEventParticipants", () => {
  it("権限つき関数 admin_list_event_participants を event_id 指定で呼ぶ (#418)", async () => {
    const { getEventParticipants } = await import("./reservationQueries");

    await getEventParticipants(EVENT_ID);

    expect(rpcMock).toHaveBeenCalledWith("admin_list_event_participants", {
      p_event_id: EVENT_ID,
    });
    expect(currentBuilder.order).toHaveBeenCalledWith("created_at", {
      ascending: true,
    });
  });

  it("成功時に行配列を返す（nickname 列を含む）", async () => {
    builderResult.data = [
      {
        reservation_id: "r1",
        display_name: "田中",
        nickname: "たろちゃん",
        is_first_time: true,
      },
      {
        reservation_id: "r2",
        display_name: "佐藤",
        nickname: null,
        is_first_time: false,
      },
    ];
    const { getEventParticipants } = await import("./reservationQueries");

    const result = await getEventParticipants(EVENT_ID);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toHaveLength(2);
      expect(result.value[0]!.display_name).toBe("田中");
      expect(result.value[0]!.nickname).toBe("たろちゃん");
      expect(result.value[1]!.nickname).toBeNull();
    }
  });

  it("空配列で空 ok を返す", async () => {
    builderResult.data = [];
    const { getEventParticipants } = await import("./reservationQueries");

    const result = await getEventParticipants(EVENT_ID);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual([]);
    }
  });

  it("RLS 拒否で PERMISSION_DENIED を返す", async () => {
    builderResult.error = { code: "42501", message: "permission denied" };
    const { getEventParticipants } = await import("./reservationQueries");

    const result = await getEventParticipants(EVENT_ID);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("PERMISSION_DENIED");
    }
  });

  it("network error で NETWORK_ERROR を返す", async () => {
    rpcMock.mockImplementationOnce(() => {
      throw new TypeError("Failed to fetch");
    });
    const { getEventParticipants } = await import("./reservationQueries");

    const result = await getEventParticipants(EVENT_ID);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("NETWORK_ERROR");
    }
  });
});
