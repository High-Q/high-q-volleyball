/**
 * features/member-role-assign の Public API（#418）。
 *
 * 会員詳細シートの「運営ロール」セクション（副幹事の任命・解除）。
 *
 * 関連:
 *   openspec/changes/admin-staff-role/specs/admin-members-list/spec.md
 */

export { default as MemberRoleSection } from "./ui/MemberRoleSection.vue";
export {
  useMemberRoleAssign,
  type UseMemberRoleAssign,
  type MemberRoleAssignStatus,
} from "./composables/useMemberRoleAssign";
