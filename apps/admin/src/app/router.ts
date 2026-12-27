import {
  createRouter,
  createWebHistory,
  type RouteLocationNormalized,
  type RouteLocationRaw,
  type RouteRecordRaw,
  type Router,
} from "vue-router";
import DashboardPage from "@/pages/DashboardPage.vue";
import EventsListPage from "@/pages/EventsListPage.vue";
import EventCreatePage from "@/pages/EventCreatePage.vue";
import EventEditPage from "@/pages/EventEditPage.vue";
import EventDetailPage from "@/pages/EventDetailPage.vue";
import MembersListPage from "@/pages/MembersListPage.vue";
import VenuesPage from "@/pages/VenuesPage.vue";
// IdentityDocuments 系は重い widget チェーン (Dialog プリミティブ + 詳細 widget の
// 多数 sub-component) を持つため lazy import で起動コストを下げる。これにより
// router.spec.ts の guard timeout (CI 弱 runner で 5s 超え) も回避する。
import LoginPage from "@/pages/LoginPage.vue";
import AuthCallbackPage from "@/pages/AuthCallbackPage.vue";
import MfaChallengePage from "@/pages/MfaChallengePage.vue";
import MfaSetupPage from "@/pages/MfaSetupPage.vue";
import {
  canAccessRoute,
  resolveHomeRouteName,
  useAuthSession,
} from "@/features/auth";

/**
 * apps/admin のルート定義 + auth guard。
 *
 * 関連:
 *   openspec/changes/admin-login-magic-link/specs/app-routing/spec.md
 *   openspec/changes/admin-login-magic-link/design.md (D4, D8)
 *   openspec/changes/admin-events-list-screen/specs/app-routing/spec.md
 *   openspec/changes/admin-staff-role/specs/app-routing/spec.md (#418 権限ベース)
 *
 * meta.permission を宣言したルートだけが管理者以外に開く。宣言の無い保護ルートは
 * 管理者専用（fail-closed）。
 */
const routes: RouteRecordRaw[] = [
  // #149 admin の `/` は dashboard 画面 (従来の /events redirect を廃止)
  // #155 meta.title はモバイル AppBar の画面タイトルに使用される (admin-shell)
  {
    path: "/",
    name: "dashboard",
    component: DashboardPage,
    meta: { title: "ダッシュボード" },
  },
  {
    path: "/events",
    name: "events",
    component: EventsListPage,
    meta: { title: "イベント", permission: "events.read" },
  },
  {
    path: "/events/new",
    name: "events-new",
    component: EventCreatePage,
    meta: { title: "イベント作成" },
  },
  {
    path: "/events/:id/edit",
    name: "events-edit",
    component: EventEditPage,
    meta: { title: "イベント編集" },
  },
  {
    path: "/events/:id",
    name: "events-detail",
    component: EventDetailPage,
    meta: { title: "イベント詳細", permission: "events.read" },
  },
  // #150 admin members list screen
  {
    path: "/members",
    name: "members",
    component: MembersListPage,
    meta: { title: "会員" },
  },
  // #151 admin venues master-detail screen（単一画面で一覧・編集・新規・削除を完結）
  {
    path: "/venues",
    name: "venues",
    component: VenuesPage,
    meta: { title: "会場" },
  },
  // #171 admin-identity-document-review (lazy import で起動コスト最小化)
  {
    path: "/identity-documents",
    name: "identity-documents",
    component: () => import("@/pages/IdentityDocumentsListPage.vue"),
    meta: { title: "本人確認書類" },
  },
  {
    path: "/identity-documents/:id",
    name: "identity-document-detail",
    component: () => import("@/pages/IdentityDocumentDetailPage.vue"),
    meta: { title: "本人確認書類" },
  },
  // #386 LINE 告知テンプレート (lazy import)
  {
    path: "/announcement-template",
    name: "announcement-template",
    component: () => import("@/pages/AnnouncementTemplatePage.vue"),
    meta: { title: "告知テンプレート" },
  },
  // general-announcements お知らせ管理（LP・予約サイト掲示 / #395・lazy import）
  {
    path: "/announcements",
    name: "announcements",
    component: () => import("@/pages/AnnouncementsPage.vue"),
    meta: { title: "お知らせ" },
  },
  // member-registration-toggle 運営設定（新規会員登録の受付トグル）
  {
    path: "/settings",
    name: "settings",
    component: () => import("@/pages/SettingsPage.vue"),
    meta: { title: "運営設定" },
  },
  {
    path: "/login",
    name: "login",
    component: LoginPage,
    meta: { public: true },
  },
  {
    path: "/auth/callback",
    name: "auth-callback",
    component: AuthCallbackPage,
    meta: { public: true },
  },
  { path: "/mfa", name: "mfa", component: MfaChallengePage },
  { path: "/mfa/setup", name: "mfa-setup", component: MfaSetupPage },
];

export function registerAuthGuard(router: Router): void {
  router.beforeEach(
    async (
      to: RouteLocationNormalized,
    ): Promise<boolean | RouteLocationRaw> => {
      const session = useAuthSession();
      await session.ready();

      const isPublic = to.meta?.public === true;
      const authed = session.status.value === "authenticated";
      const aal = session.aal.value;
      const hasFactor = session.hasMfaFactor.value;
      const access = {
        isAdmin: session.isAdmin.value,
        permissions: session.permissions.value,
      };
      // 権限から決まる着地先（管理者 → dashboard / events.read → events）
      const home = resolveHomeRouteName(access);

      // 公開ルート
      if (isPublic) {
        if (to.name === "login" && authed && aal === "aal2" && home !== null) {
          // #149 / #418 ログイン済みの着地先へ
          return { name: home };
        }
        return true;
      }

      // 未認証
      if (!authed) {
        return { name: "login" };
      }

      // AAL1 中
      if (aal === "aal1") {
        if (to.name === "mfa" || to.name === "mfa-setup") {
          return true;
        }
        return hasFactor ? { name: "mfa" } : { name: "mfa-setup" };
      }

      // AAL2 + 入れる画面が 1 つも無い（管理者でも無く権限も無い）
      if (home === null) {
        await session.signOut();
        return { name: "login", query: { reason: "not-admin" } };
      }

      // AAL2 で /mfa, /mfa/setup へ来たら着地先へ (#149)
      if (to.name === "mfa" || to.name === "mfa-setup") {
        return { name: home };
      }

      // AAL2 で入れないルート（管理者専用 / 権限なし）はサインアウトせず着地先へ (#418)
      if (!canAccessRoute(to.meta, access)) {
        return { name: home };
      }

      return true;
    },
  );
}

const router = createRouter({
  history: createWebHistory(),
  routes,
});

export default router;
export { routes };
