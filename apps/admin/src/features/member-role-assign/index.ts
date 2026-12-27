/**
 * features/member-role-assign の Public API（#418）。
 *
 * 会員詳細シートの「運営ロール」セクション（roles 表のロールを複数選択で付け外し）。
 *
 * 関連:
 *   openspec/changes/admin-staff-role/specs/admin-members-list/spec.md
 */

export { default as MemberRoleSection } from "./ui/MemberRoleSection.vue";
export {
  useMemberRoles,
  type UseMemberRoles,
  type MemberRolesStatus,
} from "./composables/useMemberRoles";
