import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { ok, err, unsafeMemberId } from "@high-q/shared";
import type { AssignableRole } from "@/entities/member";

/**
 * useMemberRoles の状態遷移テスト (#418)。
 * entities/member のロール API と useToast をモックする。
 */

const fetchRolesMock = vi.fn();
const fetchStateMock = vi.fn();
const assignMock = vi.fn();
const revokeMock = vi.fn();
const toastMock = vi.fn();

vi.mock("@/entities/member", () => ({
  fetchAssignableRoles: () => fetchRolesMock(),
  fetchMemberRoleState: (id: unknown) => fetchStateMock(id),
  assignMemberRole: (id: unknown, roleId: unknown, by: unknown) =>
    assignMock(id, roleId, by),
  revokeMemberRole: (id: unknown, roleId: unknown) => revokeMock(id, roleId),
}));

vi.mock("@/shared/ui/useToast", () => ({
  useToast: () => ({ toast: toastMock }),
}));

const MEMBER_ID = "11111111-1111-4111-8111-111111111111";
const ADMIN_ID = "22222222-2222-4222-8222-222222222222";
const STAFF = {
  id: "role-staff",
  key: "staff",
  name: "副幹事",
  description: "イベントの閲覧",
} as unknown as AssignableRole;
const TREASURER = {
  id: "role-treasurer",
  key: "treasurer",
  name: "会計",
  description: "会費の確認",
} as unknown as AssignableRole;

async function makeRoles(adminId: string | null = ADMIN_ID) {
  const { useMemberRoles } = await import("./useMemberRoles");
  const memberRef = ref(unsafeMemberId(MEMBER_ID));
  const adminRef = ref(adminId === null ? null : unsafeMemberId(adminId));
  return useMemberRoles(memberRef, adminRef);
}

beforeEach(() => {
  vi.clearAllMocks();
  fetchRolesMock.mockResolvedValue(ok([STAFF, TREASURER]));
  fetchStateMock.mockResolvedValue(ok({ isAdmin: false, roleIds: [] }));
});

describe("load", () => {
  it("ロール一覧と割り当て状態を取得して ready", async () => {
    fetchStateMock.mockResolvedValue(ok({ isAdmin: false, roleIds: ["role-staff"] }));
    const r = await makeRoles();
    await r.load();
    expect(fetchStateMock).toHaveBeenCalledWith(MEMBER_ID);
    expect(r.status.value).toBe("ready");
    expect(r.roles.value.map((x) => x.name)).toEqual(["副幹事", "会計"]);
    expect(r.isAssigned(STAFF.id)).toBe(true);
    expect(r.isAssigned(TREASURER.id)).toBe(false);
    expect(r.assignedCount.value).toBe(1);
  });

  it("対象が管理者なら targetIsAdmin=true", async () => {
    fetchStateMock.mockResolvedValue(ok({ isAdmin: true, roleIds: [] }));
    const r = await makeRoles();
    await r.load();
    expect(r.targetIsAdmin.value).toBe(true);
  });

  it("どちらかの取得に失敗したら error", async () => {
    fetchRolesMock.mockResolvedValue(err({ code: "SERVER_ERROR", message: "x" }));
    const r = await makeRoles();
    await r.load();
    expect(r.status.value).toBe("error");
  });
});

describe("setRole", () => {
  it("任命成功で割り当てに加わり、ロール名入りのトースト", async () => {
    assignMock.mockResolvedValue(ok(undefined));
    const r = await makeRoles();
    await r.load();
    const changed = await r.setRole(STAFF, true);
    expect(assignMock).toHaveBeenCalledWith(MEMBER_ID, "role-staff", ADMIN_ID);
    expect(changed).toBe(true);
    expect(r.isAssigned(STAFF.id)).toBe(true);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: "副幹事に任命しました" }),
    );
  });

  it("複数ロールを重ねて持てる", async () => {
    fetchStateMock.mockResolvedValue(ok({ isAdmin: false, roleIds: ["role-staff"] }));
    assignMock.mockResolvedValue(ok(undefined));
    const r = await makeRoles();
    await r.load();
    await r.setRole(TREASURER, true);
    expect(r.isAssigned(STAFF.id)).toBe(true);
    expect(r.isAssigned(TREASURER.id)).toBe(true);
    expect(r.assignedCount.value).toBe(2);
  });

  it("解除成功で割り当てから外れる", async () => {
    fetchStateMock.mockResolvedValue(ok({ isAdmin: false, roleIds: ["role-staff"] }));
    revokeMock.mockResolvedValue(ok(undefined));
    const r = await makeRoles();
    await r.load();
    const changed = await r.setRole(STAFF, false);
    expect(revokeMock).toHaveBeenCalledWith(MEMBER_ID, "role-staff");
    expect(changed).toBe(true);
    expect(r.isAssigned(STAFF.id)).toBe(false);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: "副幹事を解除しました" }),
    );
  });

  it("二重任命 (ALREADY_ASSIGNED) は「すでに〜です」で状態を取り直す", async () => {
    assignMock.mockResolvedValue(err({ code: "ALREADY_ASSIGNED", message: "dup" }));
    const r = await makeRoles();
    await r.load();
    fetchStateMock.mockResolvedValue(ok({ isAdmin: false, roleIds: ["role-staff"] }));
    const changed = await r.setRole(STAFF, true);
    expect(changed).toBe(true);
    expect(r.isAssigned(STAFF.id)).toBe(true);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: "すでに副幹事です" }),
    );
  });

  it("解除済み (NOT_ASSIGNED) は「すでに解除されています」で取り直す", async () => {
    fetchStateMock.mockResolvedValue(ok({ isAdmin: false, roleIds: ["role-staff"] }));
    revokeMock.mockResolvedValue(err({ code: "NOT_ASSIGNED", message: "none" }));
    const r = await makeRoles();
    await r.load();
    fetchStateMock.mockResolvedValue(ok({ isAdmin: false, roleIds: [] }));
    const changed = await r.setRole(STAFF, false);
    expect(changed).toBe(true);
    expect(r.isAssigned(STAFF.id)).toBe(false);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: "すでに解除されています" }),
    );
  });

  it("権限エラーは「この会員には設定できません」で状態は変えない", async () => {
    assignMock.mockResolvedValue(err({ code: "PERMISSION_DENIED", message: "rls" }));
    const r = await makeRoles();
    await r.load();
    const changed = await r.setRole(STAFF, true);
    expect(changed).toBe(false);
    expect(r.isAssigned(STAFF.id)).toBe(false);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "この会員には設定できません",
        variant: "destructive",
      }),
    );
  });

  it("通信失敗は再試行を促すトースト", async () => {
    assignMock.mockResolvedValue(err({ code: "NETWORK_ERROR", message: "net" }));
    const r = await makeRoles();
    await r.load();
    const changed = await r.setRole(STAFF, true);
    expect(changed).toBe(false);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: "変更できませんでした", variant: "destructive" }),
    );
  });

  it("ログイン中の管理者 id が無ければ任命しない", async () => {
    const r = await makeRoles(null);
    await r.load();
    const changed = await r.setRole(STAFF, true);
    expect(changed).toBe(false);
    expect(assignMock).not.toHaveBeenCalled();
  });
});
