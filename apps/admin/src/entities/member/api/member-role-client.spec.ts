import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MemberId } from "@high-q/shared";
import type { RoleId } from "../model/member.types";

/**
 * member_roles / roles を扱う API layer のテスト (#418)。
 * テーブルごとに 1 つの thenable builder を返し、最後の await で結果を返す。
 */
type Res = { data: unknown; error: unknown };

const results: Record<string, Res> = {};
const calls: Record<string, Array<[string, unknown[]]>> = {};

function makeBuilder(table: string) {
  calls[table] = [];
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      calls[table]!.push([name, args]);
      return builder;
    };
  const builder: Record<string, unknown> = {
    select: record("select"),
    insert: record("insert"),
    delete: record("delete"),
    eq: record("eq"),
    order: record("order"),
    maybeSingle: vi.fn(async () => results[table] ?? { data: null, error: null }),
    then: (resolve: (v: Res) => unknown) =>
      Promise.resolve(results[table] ?? { data: [], error: null }).then(resolve),
  };
  return builder;
}

const fromMock = vi.fn((table: string) => makeBuilder(table));
vi.mock("@/shared/api/supabase", () => ({
  getSupabase: () => ({ from: fromMock }),
}));

const MEMBER = "00000000-0000-0000-0000-0000000000aa" as unknown as MemberId;
const ADMIN = "00000000-0000-0000-0000-0000000000ad" as unknown as MemberId;

const STAFF_ROLE = "role-staff" as unknown as RoleId;

beforeEach(() => {
  vi.clearAllMocks();
  for (const k of Object.keys(results)) delete results[k];
});

describe("fetchAssignableRoles", () => {
  it("roles を表示名の昇順で取得する", async () => {
    results.roles = {
      data: [
        { id: "role-staff", key: "staff", name: "副幹事", description: "イベントの閲覧" },
      ],
      error: null,
    };
    const { fetchAssignableRoles } = await import("./member-role-client");

    const result = await fetchAssignableRoles();

    expect(fromMock).toHaveBeenCalledWith("roles");
    expect(calls.roles).toContainEqual(["select", ["id, key, name, description"]]);
    expect(calls.roles).toContainEqual(["order", ["name", { ascending: true }]]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value[0]!.name).toBe("副幹事");
  });
});

describe("fetchMemberRoleState", () => {
  it("members から role と member_id 側 FK で埋め込んだ role_id を 1 クエリで取得する", async () => {
    results.members = {
      data: { role: "member", member_roles: [{ role_id: "role-staff" }] },
      error: null,
    };
    const { fetchMemberRoleState } = await import("./member-role-client");

    const result = await fetchMemberRoleState(MEMBER);

    expect(fromMock).toHaveBeenCalledWith("members");
    expect(calls.members).toContainEqual([
      "select",
      ["role, member_roles!member_roles_member_id_fkey(role_id)"],
    ]);
    expect(calls.members).toContainEqual(["eq", ["id", MEMBER]]);
    expect(result).toEqual({
      ok: true,
      value: { isAdmin: false, roleIds: ["role-staff"] },
    });
  });

  it("管理者は isAdmin=true", async () => {
    results.members = { data: { role: "admin", member_roles: [] }, error: null };
    const { fetchMemberRoleState } = await import("./member-role-client");

    const result = await fetchMemberRoleState(MEMBER);

    expect(result).toEqual({ ok: true, value: { isAdmin: true, roleIds: [] } });
  });

  it("権限エラーは PERMISSION_DENIED", async () => {
    results.members = {
      data: null,
      error: { code: "42501", message: "permission denied" },
    };
    const { fetchMemberRoleState } = await import("./member-role-client");

    const result = await fetchMemberRoleState(MEMBER);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("PERMISSION_DENIED");
  });
});

describe("assignMemberRole", () => {
  it("member_roles に role_id・assigned_by 付きで insert する", async () => {
    results.member_roles = { data: null, error: null };
    const { assignMemberRole } = await import("./member-role-client");

    const result = await assignMemberRole(MEMBER, STAFF_ROLE, ADMIN);

    expect(calls.member_roles).toContainEqual([
      "insert",
      [{ member_id: MEMBER, role_id: "role-staff", assigned_by: ADMIN }],
    ]);
    expect(result.ok).toBe(true);
  });

  it("一意制約違反 (23505) は ALREADY_ASSIGNED", async () => {
    results.member_roles = {
      data: null,
      error: { code: "23505", message: "duplicate key value" },
    };
    const { assignMemberRole } = await import("./member-role-client");

    const result = await assignMemberRole(MEMBER, STAFF_ROLE, ADMIN);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("ALREADY_ASSIGNED");
  });

  it("RLS 違反 (42501: 管理者を対象にした等) は PERMISSION_DENIED", async () => {
    results.member_roles = {
      data: null,
      error: { code: "42501", message: "new row violates row-level security policy" },
    };
    const { assignMemberRole } = await import("./member-role-client");

    const result = await assignMemberRole(MEMBER, STAFF_ROLE, ADMIN);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("PERMISSION_DENIED");
  });
});

describe("revokeMemberRole", () => {
  it("member_id × role_id で delete し、削除行を返す", async () => {
    results.member_roles = { data: [{ member_id: MEMBER }], error: null };
    const { revokeMemberRole } = await import("./member-role-client");

    const result = await revokeMemberRole(MEMBER, STAFF_ROLE);

    expect(calls.member_roles).toContainEqual(["delete", []]);
    expect(calls.member_roles).toContainEqual(["eq", ["member_id", MEMBER]]);
    expect(calls.member_roles).toContainEqual(["eq", ["role_id", "role-staff"]]);
    expect(result.ok).toBe(true);
  });

  it("削除 0 件は NOT_ASSIGNED", async () => {
    results.member_roles = { data: [], error: null };
    const { revokeMemberRole } = await import("./member-role-client");

    const result = await revokeMemberRole(MEMBER, STAFF_ROLE);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("NOT_ASSIGNED");
  });
});

describe("network error", () => {
  it("fetch 失敗 (TypeError) は NETWORK_ERROR", async () => {
    fromMock.mockImplementationOnce(() => {
      throw new TypeError("Failed to fetch");
    });
    const { fetchMemberRoleState } = await import("./member-role-client");

    const result = await fetchMemberRoleState(MEMBER);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("NETWORK_ERROR");
  });
});
