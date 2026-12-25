/**
 * features/auth — 管理画面の権限キー（#418）。
 *
 * DB の `public.permissions` seed と一致させる（permissions.spec.ts で固定）。
 * 管理画面は「副幹事なら」とは書かず、常にこの権限キーで出し分ける。
 *
 * 関連:
 *   openspec/changes/admin-staff-role/design.md (D2, D5)
 *   supabase/migrations/20261226000000_role_permissions.sql
 */
export const PERMISSIONS = [
  "events.read",
  "events.write",
  "participants.read",
  "members.read",
  "members.contact.read",
  "reservations.checkin",
  "reservations.guest_count.update",
  "reservations.cancel",
  "announcements.copy",
  "roles.assign",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const PERMISSION_SET: ReadonlySet<string> = new Set(PERMISSIONS);

export function isPermission(value: string): value is Permission {
  return PERMISSION_SET.has(value);
}
