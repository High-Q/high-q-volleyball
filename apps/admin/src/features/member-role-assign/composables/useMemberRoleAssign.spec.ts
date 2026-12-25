import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { ok, err, unsafeMemberId } from "@high-q/shared";

/**
 * useMemberRoleAssign の状態遷移テスト (#418)。
 * entities/member のロール API と useToast をモックする。
 */

const fetchKeysMock = vi.fn();
const assignMock = vi.fn();
const revokeMock = vi.fn();
const toastMock = vi.fn();

vi.mock("@/entities/member", () => ({
  fetchMemberRoleState: (id: unknown) => fetchKeysMock(id),
  assignMemberRole: (id: unknown, key: unknown, by: unknown) =>
    assignMock(id, key, by),
  revokeMemberRole: (id: unknown, key: unknown) => revokeMock(id, key),
}));

vi.mock("@/shared/ui/useToast", () => ({
  useToast: () => ({ toast: toastMock }),
}));

const MEMBER_ID = "11111111-1111-4111-8111-111111111111";
const ADMIN_ID = "22222222-2222-4222-8222-222222222222";

async function makeAssign(adminId: string | null = ADMIN_ID) {
  const { useMemberRoleAssign } = await import("./useMemberRoleAssign");
  const memberRef = ref(unsafeMemberId(MEMBER_ID));
  const adminRef = ref(adminId === null ? null : unsafeMemberId(adminId));
  return useMemberRoleAssign(memberRef, adminRef);
}

beforeEach(() => {
  vi.clearAllMocks();
  fetchKeysMock.mockResolvedValue(ok({ isAdmin: false, roleKeys: [] }));
});

describe("load", () => {
  it("副幹事なら isStaff=true で ready", async () => {
    fetchKeysMock.mockResolvedValue(ok({ isAdmin: false, roleKeys: ["staff"] }));
    const a = await makeAssign();
    await a.load();
    expect(fetchKeysMock).toHaveBeenCalledWith(MEMBER_ID);
    expect(a.status.value).toBe("ready");
    expect(a.isStaff.value).toBe(true);
  });

  it("ロールなしなら isStaff=false", async () => {
    const a = await makeAssign();
    await a.load();
    expect(a.isStaff.value).toBe(false);
  });

  it("対象が管理者なら targetIsAdmin=true", async () => {
    fetchKeysMock.mockResolvedValue(ok({ isAdmin: true, roleKeys: [] }));
    const a = await makeAssign();
    await a.load();
    expect(a.targetIsAdmin.value).toBe(true);
  });

  it("取得失敗で error", async () => {
    fetchKeysMock.mockResolvedValue(err({ code: "SERVER_ERROR", message: "x" }));
    const a = await makeAssign();
    await a.load();
    expect(a.status.value).toBe("error");
  });
});

describe("assignStaff", () => {
  it("成功で isStaff=true・成功トースト・true を返す", async () => {
    assignMock.mockResolvedValue(ok(undefined));
    const a = await makeAssign();
    await a.load();
    const changed = await a.assignStaff();
    expect(assignMock).toHaveBeenCalledWith(MEMBER_ID, "staff", ADMIN_ID);
    expect(changed).toBe(true);
    expect(a.isStaff.value).toBe(true);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: "副幹事に任命しました" }),
    );
  });

  it("二重任命 (ALREADY_ASSIGNED) は「すでに副幹事です」で状態を取り直す", async () => {
    assignMock.mockResolvedValue(err({ code: "ALREADY_ASSIGNED", message: "dup" }));
    const a = await makeAssign();
    await a.load();
    fetchKeysMock.mockResolvedValue(ok({ isAdmin: false, roleKeys: ["staff"] }));
    const changed = await a.assignStaff();
    expect(changed).toBe(true);
    expect(fetchKeysMock).toHaveBeenCalledTimes(2);
    expect(a.isStaff.value).toBe(true);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: "すでに副幹事です" }),
    );
  });

  it("権限エラーは「この会員には設定できません」", async () => {
    assignMock.mockResolvedValue(err({ code: "PERMISSION_DENIED", message: "rls" }));
    const a = await makeAssign();
    await a.load();
    const changed = await a.assignStaff();
    expect(changed).toBe(false);
    expect(a.isStaff.value).toBe(false);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "この会員には設定できません",
        variant: "destructive",
      }),
    );
  });

  it("通信失敗は再試行を促すトースト", async () => {
    assignMock.mockResolvedValue(err({ code: "NETWORK_ERROR", message: "net" }));
    const a = await makeAssign();
    await a.load();
    const changed = await a.assignStaff();
    expect(changed).toBe(false);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "変更できませんでした",
        variant: "destructive",
      }),
    );
  });

  it("ログイン中の管理者 id が無ければ呼ばない", async () => {
    const a = await makeAssign(null);
    await a.load();
    const changed = await a.assignStaff();
    expect(changed).toBe(false);
    expect(assignMock).not.toHaveBeenCalled();
  });
});

describe("revokeStaff", () => {
  it("成功で isStaff=false・成功トースト", async () => {
    fetchKeysMock.mockResolvedValue(ok({ isAdmin: false, roleKeys: ["staff"] }));
    revokeMock.mockResolvedValue(ok(undefined));
    const a = await makeAssign();
    await a.load();
    const changed = await a.revokeStaff();
    expect(revokeMock).toHaveBeenCalledWith(MEMBER_ID, "staff");
    expect(changed).toBe(true);
    expect(a.isStaff.value).toBe(false);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: "副幹事を解除しました" }),
    );
  });

  it("解除済み (NOT_ASSIGNED) は「すでに解除されています」で取り直す", async () => {
    fetchKeysMock.mockResolvedValue(ok({ isAdmin: false, roleKeys: ["staff"] }));
    revokeMock.mockResolvedValue(err({ code: "NOT_ASSIGNED", message: "none" }));
    const a = await makeAssign();
    await a.load();
    fetchKeysMock.mockResolvedValue(ok({ isAdmin: false, roleKeys: [] }));
    const changed = await a.revokeStaff();
    expect(changed).toBe(true);
    expect(a.isStaff.value).toBe(false);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: "すでに解除されています" }),
    );
  });
});
