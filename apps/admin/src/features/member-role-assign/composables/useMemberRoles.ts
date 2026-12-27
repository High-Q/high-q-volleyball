import { computed, ref, type ComputedRef, type Ref } from "vue";
import type { MemberId } from "@high-q/shared";
import {
  assignMemberRole,
  fetchAssignableRoles,
  fetchMemberRoleState,
  revokeMemberRole,
  type AssignableRole,
  type RoleError,
  type RoleId,
} from "@/entities/member";
import { useToast } from "@/shared/ui/useToast";

/**
 * 会員の運営ロールの割り当て・解除（#418）。
 *
 * - load() で「選べるロールの一覧（roles 表）」と「対象会員の割り当て状態」を並行取得
 * - 1 人に複数ロールを割り当てられる。setRole(role, assign) で 1 ロールずつ付け外しし、
 *   結果をトーストで通知する。表示を変えるべきとき（成功・二重操作で状態がずれていたとき）
 *   に true を返す
 * - 確認ダイアログは UI（MemberRoleSection）側で挟む
 *
 * spec: openspec/changes/admin-staff-role/specs/admin-members-list/spec.md
 */

export type MemberRolesStatus = "loading" | "error" | "ready";

export interface UseMemberRoles {
  status: Ref<MemberRolesStatus>;
  /** 選べる運営ロール（表示名の昇順） */
  roles: Ref<AssignableRole[]>;
  /** 対象会員が管理者か（管理者には割り当て UI を出さない） */
  targetIsAdmin: Ref<boolean>;
  /** 処理中のロール（その行の Checkbox を無効化する） */
  savingRoleId: Ref<RoleId | null>;
  isAssigned: (roleId: RoleId) => boolean;
  assignedCount: ComputedRef<number>;
  load: () => Promise<void>;
  setRole: (role: AssignableRole, assign: boolean) => Promise<boolean>;
}

export function useMemberRoles(
  memberId: Ref<MemberId | null>,
  adminMemberId: Ref<MemberId | null>,
): UseMemberRoles {
  const { toast } = useToast();
  const status = ref<MemberRolesStatus>("loading");
  const roles = ref<AssignableRole[]>([]);
  const assignedIds = ref<ReadonlySet<RoleId>>(new Set());
  const targetIsAdmin = ref(false);
  const savingRoleId = ref<RoleId | null>(null);

  const assignedCount = computed(() => assignedIds.value.size);

  function isAssigned(roleId: RoleId): boolean {
    return assignedIds.value.has(roleId);
  }

  async function load(): Promise<void> {
    const id = memberId.value;
    if (id === null) return;
    status.value = "loading";
    const [rolesResult, stateResult] = await Promise.all([
      fetchAssignableRoles(),
      fetchMemberRoleState(id),
    ]);
    if (!rolesResult.ok || !stateResult.ok) {
      status.value = "error";
      return;
    }
    roles.value = rolesResult.value;
    targetIsAdmin.value = stateResult.value.isAdmin;
    assignedIds.value = new Set(stateResult.value.roleIds);
    status.value = "ready";
  }

  function notifyFailure(error: RoleError): void {
    if (error.code === "PERMISSION_DENIED") {
      toast({
        title: "この会員には設定できません",
        description: "管理者は運営ロールの対象にできません。",
        variant: "destructive",
      });
      return;
    }
    toast({
      title: "変更できませんでした",
      description: "時間をおいて再度お試しください。",
      variant: "destructive",
    });
  }

  async function setRole(role: AssignableRole, assign: boolean): Promise<boolean> {
    const id = memberId.value;
    const admin = adminMemberId.value;
    if (id === null || (assign && admin === null)) return false;

    savingRoleId.value = role.id;
    const result = assign
      ? await assignMemberRole(id, role.id, admin as MemberId)
      : await revokeMemberRole(id, role.id);
    savingRoleId.value = null;

    if (result.ok) {
      const next = new Set(assignedIds.value);
      if (assign) next.add(role.id);
      else next.delete(role.id);
      assignedIds.value = next;
      toast({
        title: assign ? `${role.name}に任命しました` : `${role.name}を解除しました`,
      });
      return true;
    }
    if (result.error.code === "ALREADY_ASSIGNED") {
      toast({ title: `すでに${role.name}です` });
      await load();
      return true;
    }
    if (result.error.code === "NOT_ASSIGNED") {
      toast({ title: "すでに解除されています" });
      await load();
      return true;
    }
    notifyFailure(result.error);
    return false;
  }

  return {
    status,
    roles,
    targetIsAdmin,
    savingRoleId,
    isAssigned,
    assignedCount,
    load,
    setRole,
  };
}
