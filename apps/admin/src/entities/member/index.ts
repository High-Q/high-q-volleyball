/**
 * entities/member の Public API。
 *
 * 関連:
 *   openspec/changes/admin-members-list-screen/specs/admin-members-list/spec.md
 */

export type {
  MemberListRow,
  MemberExportRow,
  MemberHistoryRow,
  MemberSummary,
  RoleId,
  RoleKey,
  AssignableRole,
} from "./model/member.types";
export { EXPERIENCE_LABEL } from "./model/member.types";

export {
  fetchMembersList,
  fetchMembersSummary,
  fetchMemberHistory,
  fetchMemberListRowById,
  fetchMemberCorrectionRequests,
  fetchMembersForExport,
  updateMemberAdminNote,
  type ExperienceFilter,
  type AttendedRange,
  type LastPeriod,
  type MembersListSortKey,
  type MembersListFilters,
  type MembersListSort,
  type MembersListPage,
  type MembersListResult,
  type FetchError,
  type FetchErrorCode,
} from "./api/member-client";

export {
  fetchAssignableRoles,
  fetchMemberRoleState,
  assignMemberRole,
  revokeMemberRole,
  type RoleError,
  type RoleErrorCode,
  type MemberRoleState,
} from "./api/member-role-client";
