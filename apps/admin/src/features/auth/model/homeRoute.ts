import type { Permission } from "./permissions";

/**
 * 権限から決まる着地先のルート名（#418）。
 *
 * ログイン直後・MFA 完了後・`/login` 再訪時・権限の無いルートへの
 * アクセス時の遷移先をここに集約する。各ページで `dashboard` を直指定しない。
 * 順序: ダッシュボード（管理者のみ）→ イベント一覧（events.read）。
 *
 * 関連: openspec/changes/admin-staff-role/specs/admin-auth/spec.md
 */
export type HomeRouteName = "dashboard" | "events";

export type AccessState = {
  isAdmin: boolean | null;
  permissions: ReadonlySet<Permission> | null;
};

export function resolveHomeRouteName(access: AccessState): HomeRouteName | null {
  if (access.isAdmin === true) {
    return "dashboard";
  }
  if (access.permissions?.has("events.read")) {
    return "events";
  }
  return null;
}
