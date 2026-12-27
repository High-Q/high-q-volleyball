import type { AccessState } from "./homeRoute";
import type { Permission } from "./permissions";

export type RouteAccessMeta = {
  public?: boolean;
  permission?: Permission;
};

/**
 * ルートに入れるか（#418）。auth guard とナビの出し分けで共有する。
 *
 * - public ルートは誰でも可
 * - 権限を宣言したルートは、その権限を持てば可（管理者は常に可）
 * - 宣言の無い保護ルートは管理者専用（fail-closed）
 *
 * 関連: openspec/changes/admin-staff-role/specs/app-routing/spec.md
 */
export function canAccessRoute(
  meta: RouteAccessMeta | undefined,
  access: AccessState,
): boolean {
  if (meta?.public === true) {
    return true;
  }
  if (access.isAdmin === true) {
    return true;
  }
  if (meta?.permission === undefined) {
    return false;
  }
  return access.permissions?.has(meta.permission) ?? false;
}
