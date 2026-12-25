import type { RouteLocationRaw } from "vue-router";
import { resolveHomeRouteName } from "./homeRoute";
import type { Permission } from "./permissions";

type RouterLike = {
  replace: (to: RouteLocationRaw) => unknown;
};

type SessionLike = {
  isAdmin: { value: boolean | null };
  permissions: { value: ReadonlySet<Permission> | null };
  signOut: () => Promise<void>;
};

/**
 * 権限から決まる着地先へ遷移する（#418）。
 * 入れる画面が 1 つも無ければサインアウトして `/login?reason=not-admin`。
 * ログイン直後（AuthCallback）・MFA 完了後のページから呼ぶ。
 */
export async function navigateHome(
  router: RouterLike,
  session: SessionLike,
): Promise<void> {
  const name = resolveHomeRouteName({
    isAdmin: session.isAdmin.value,
    permissions: session.permissions.value,
  });
  if (name === null) {
    await session.signOut();
    void router.replace({ name: "login", query: { reason: "not-admin" } });
    return;
  }
  void router.replace({ name });
}
