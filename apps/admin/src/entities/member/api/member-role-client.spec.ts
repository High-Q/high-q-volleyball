import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MemberId } from "@high-q/shared";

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

beforeEach(() => {
  vi.clearAllMocks();
  for (const k of Object.keys(results)) delete results[k];
  results.roles = { data: { id: "role-staff" }, error: null };
});

describe("fetchMemberRoleState", () => {
  it("members から role と member_id 側 FK で埋め込んだロールキーを 1 クエリで取得する", async () => {
    results.members = {
      data: { role: "member", member_roles: [{ role: { key: "staff" } }] },
      error: null,
    };
    const { fetchMemberRoleState } = await import("./member-role-client");

    const result = await fetchMemberRoleState(MEMBER);

    expect(fromMock).toHaveBeenCalledWith("members");
    expect(calls.members).toContainEqual([
      "select",
      ["role, member_roles!member_roles_member_id_fkey(role:roles(key))"],
    ]);
    expect(calls.members).toContainEqual(["eq", ["id", MEMBER]]);
    expect(result).toEqual({
      ok: true,
      value: { isAdmin: false, roleKeys: ["staff"] },
    });
  });

  it("管理者は isAdmin=true", async () => {
    results.members = { data: { role: "admin", member_roles: [] }, error: null };
    const { fetchMemberRoleState } = await import("./member-role-client");

    const result = await fetchMemberRoleState(MEMBER);

    expect(result).toEqual({ ok: true, value: { isAdmin: true, roleKeys: [] } });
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
  it("roles から id を引いて member_roles に assigned_by 付きで insert する", async () => {
    results.member_roles = { data: null, error: null };
    const { assignMemberRole } = await import("./member-role-client");

    const result = await assignMemberRole(MEMBER, "staff", ADMIN);

    expect(calls.roles).toContainEqual(["eq", ["key", "staff"]]);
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

    const result = await assignMemberRole(MEMBER, "staff", ADMIN);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("ALREADY_ASSIGNED");
  });

  it("RLS 違反 (42501: 管理者を対象にした等) は PERMISSION_DENIED", async () => {
    results.member_roles = {
      data: null,
      error: { code: "42501", message: "new row violates row-level security policy" },
    };
    const { assignMemberRole } = await import("./member-role-client");

    const result = await assignMemberRole(MEMBER, "staff", ADMIN);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("PERMISSION_DENIED");
  });

  it("ロールが見つからなければ SERVER_ERROR", async () => {
    results.roles = { data: null, error: null };
    const { assignMemberRole } = await import("./member-role-client");

    const result = await assignMemberRole(MEMBER, "staff", ADMIN);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("SERVER_ERROR");
  });
});

describe("revokeMemberRole", () => {
  it("member_id × role_id で delete し、削除行を返す", async () => {
    results.member_roles = { data: [{ member_id: MEMBER }], error: null };
    const { revokeMemberRole } = await import("./member-role-client");

    const result = await revokeMemberRole(MEMBER, "staff");

    expect(calls.member_roles).toContainEqual(["delete", []]);
    expect(calls.member_roles).toContainEqual(["eq", ["member_id", MEMBER]]);
    expect(calls.member_roles).toContainEqual(["eq", ["role_id", "role-staff"]]);
    expect(result.ok).toBe(true);
  });

  it("削除 0 件は NOT_ASSIGNED", async () => {
    results.member_roles = { data: [], error: null };
    const { revokeMemberRole } = await import("./member-role-client");

    const result = await revokeMemberRole(MEMBER, "staff");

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
