import { computed, ref, type ComputedRef, type Ref } from "vue";
import type { MemberId } from "@high-q/shared";
import {
  assignMemberRole,
  fetchMemberRoleState,
  revokeMemberRole,
  type RoleError,
  type RoleKey,
} from "@/entities/member";
import { useToast } from "@/shared/ui/useToast";

/**
 * 会員の運営ロール（副幹事）の任命・解除（#418）。
 *
 * - load() で対象会員の割り当てロールと管理者かどうかを取得（loading → ready / error）
 * - assignStaff() / revokeStaff() は結果をトーストで通知し、表示を変えるべきとき
 *   （成功・二重操作で状態がずれていたとき）に true を返す
 * - 確認ダイアログは UI（MemberRoleSection）側で挟む
 *
 * spec: openspec/changes/admin-staff-role/specs/admin-members-list/spec.md
 */

export type MemberRoleAssignStatus = "loading" | "error" | "ready";

export interface UseMemberRoleAssign {
  status: Ref<MemberRoleAssignStatus>;
  /** 対象会員が管理者か（管理者には任命 UI を出さない） */
  targetIsAdmin: Ref<boolean>;
  isStaff: ComputedRef<boolean>;
  saving: Ref<boolean>;
  load: () => Promise<void>;
  assignStaff: () => Promise<boolean>;
  revokeStaff: () => Promise<boolean>;
}

const STAFF: RoleKey = "staff";

export function useMemberRoleAssign(
  memberId: Ref<MemberId | null>,
  adminMemberId: Ref<MemberId | null>,
): UseMemberRoleAssign {
  const { toast } = useToast();
  const status = ref<MemberRoleAssignStatus>("loading");
  const roleKeys = ref<RoleKey[]>([]);
  const targetIsAdmin = ref(false);
  const saving = ref(false);
  const isStaff = computed(() => roleKeys.value.includes(STAFF));

  async function load(): Promise<void> {
    const id = memberId.value;
    if (id === null) return;
    status.value = "loading";
    const result = await fetchMemberRoleState(id);
    if (!result.ok) {
      status.value = "error";
      return;
    }
    targetIsAdmin.value = result.value.isAdmin;
    roleKeys.value = result.value.roleKeys;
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

  async function assignStaff(): Promise<boolean> {
    const id = memberId.value;
    const admin = adminMemberId.value;
    if (id === null || admin === null) return false;
    saving.value = true;
    const result = await assignMemberRole(id, STAFF, admin);
    saving.value = false;
    if (result.ok) {
      roleKeys.value = [...roleKeys.value, STAFF];
      toast({ title: "副幹事に任命しました" });
      return true;
    }
    if (result.error.code === "ALREADY_ASSIGNED") {
      toast({ title: "すでに副幹事です" });
      await load();
      return true;
    }
    notifyFailure(result.error);
    return false;
  }

  async function revokeStaff(): Promise<boolean> {
    const id = memberId.value;
    if (id === null) return false;
    saving.value = true;
    const result = await revokeMemberRole(id, STAFF);
    saving.value = false;
    if (result.ok) {
      roleKeys.value = roleKeys.value.filter((key) => key !== STAFF);
      toast({ title: "副幹事を解除しました" });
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

  return { status, targetIsAdmin, isStaff, saving, load, assignStaff, revokeStaff };
}
