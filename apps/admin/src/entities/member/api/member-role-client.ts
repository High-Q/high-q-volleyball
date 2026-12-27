import { type Result, ok, err } from "@high-q/shared";
import type { MemberId } from "@high-q/shared";
import { getSupabase } from "@/shared/api/supabase";
import type { AssignableRole, RoleId } from "../model/member.types";

/**
 * 運営ロール（roles）と会員へのロール割り当て（member_roles）を扱う API layer（#418）。
 *
 * - ロールの一覧は roles 表から読む（ロールが増えても画面のコードを変えない）
 * - 読み書きとも RLS で管理者のみ。管理者を割り当て対象にする insert は
 *   RLS の WITH CHECK で拒否される（42501）
 * - 1 人に複数ロールを割り当てられる（権限は合算）
 *
 * 関連:
 *   openspec/changes/admin-staff-role/specs/role-permissions/spec.md
 *   openspec/changes/admin-staff-role/specs/admin-members-list/spec.md
 */

export type RoleErrorCode =
  | "NETWORK_ERROR"
  | "SERVER_ERROR"
  | "PERMISSION_DENIED"
  | "ALREADY_ASSIGNED"
  | "NOT_ASSIGNED";

export interface RoleError {
  code: RoleErrorCode;
  message: string;
}

function classifyError(error: { code?: string; message: string }): RoleErrorCode {
  if (error.code === "23505") {
    return "ALREADY_ASSIGNED";
  }
  if (error.code === "42501" || /permission|row-level security/i.test(error.message)) {
    return "PERMISSION_DENIED";
  }
  return "SERVER_ERROR";
}

function fromCause(cause: unknown): RoleError {
  if (cause instanceof TypeError) {
    return { code: "NETWORK_ERROR", message: cause.message };
  }
  const message = cause instanceof Error ? cause.message : String(cause);
  return { code: "SERVER_ERROR", message };
}

/** 選べる運営ロールの一覧（表示名の昇順）。 */
export async function fetchAssignableRoles(): Promise<
  Result<AssignableRole[], RoleError>
> {
  try {
    const { data, error } = await getSupabase()
      .from("roles")
      .select("id, key, name, description")
      .order("name", { ascending: true });
    if (error) {
      return err({ code: classifyError(error), message: error.message });
    }
    return ok((data ?? []) as unknown as AssignableRole[]);
  } catch (cause) {
    return err(fromCause(cause));
  }
}

type MemberRoleStateRow = {
  role: string;
  member_roles: ReadonlyArray<{ role_id: string }> | null;
};

export interface MemberRoleState {
  /** 対象会員が管理者（members.role = 'admin'）か。管理者は割り当て対象にしない */
  isAdmin: boolean;
  /** 割り当てられた運営ロールの id */
  roleIds: RoleId[];
}

/**
 * 対象会員の運営ロールの状態を 1 クエリで取得する。
 * member_roles → members の FK は member_id / assigned_by の 2 本あるため、
 * 埋め込みは member_id 側の FK 名を明示する（PGRST201 回避）。
 */
export async function fetchMemberRoleState(
  memberId: MemberId,
): Promise<Result<MemberRoleState, RoleError>> {
  try {
    const { data, error } = await getSupabase()
      .from("members")
      .select("role, member_roles!member_roles_member_id_fkey(role_id)")
      .eq("id", memberId as unknown as string)
      .maybeSingle();
    if (error) {
      return err({ code: classifyError(error), message: error.message });
    }
    const row = data as unknown as MemberRoleStateRow | null;
    if (row === null) {
      return err({ code: "SERVER_ERROR", message: `member not found: ${memberId}` });
    }
    return ok({
      isAdmin: row.role === "admin",
      roleIds: (row.member_roles ?? []).map((mr) => mr.role_id as RoleId),
    });
  } catch (cause) {
    return err(fromCause(cause));
  }
}

/** 会員にロールを割り当てる。二重割り当ては ALREADY_ASSIGNED。 */
export async function assignMemberRole(
  memberId: MemberId,
  roleId: RoleId,
  assignedBy: MemberId,
): Promise<Result<void, RoleError>> {
  try {
    const { error } = await getSupabase()
      .from("member_roles")
      .insert({
        member_id: memberId as unknown as string,
        role_id: roleId as unknown as string,
        assigned_by: assignedBy as unknown as string,
      });
    if (error) {
      return err({ code: classifyError(error), message: error.message });
    }
    return ok(undefined);
  } catch (cause) {
    return err(fromCause(cause));
  }
}

/** 会員のロールを外す。すでに外れていれば NOT_ASSIGNED。 */
export async function revokeMemberRole(
  memberId: MemberId,
  roleId: RoleId,
): Promise<Result<void, RoleError>> {
  try {
    const { data, error } = await getSupabase()
      .from("member_roles")
      .delete()
      .eq("member_id", memberId as unknown as string)
      .eq("role_id", roleId as unknown as string)
      .select("member_id");
    if (error) {
      return err({ code: classifyError(error), message: error.message });
    }
    if (!data || data.length === 0) {
      return err({
        code: "NOT_ASSIGNED",
        message: `member ${memberId} does not have role ${roleId}`,
      });
    }
    return ok(undefined);
  } catch (cause) {
    return err(fromCause(cause));
  }
}
