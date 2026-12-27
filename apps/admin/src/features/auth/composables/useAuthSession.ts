import {
  computed,
  inject,
  ref,
  shallowRef,
  type App,
  type ComputedRef,
  type InjectionKey,
  type Ref,
} from "vue";
import type { Session } from "@supabase/supabase-js";
import {
  fetchMyPermissions,
  getAal,
  getSession,
  listMfaFactors,
  onAuthStateChange,
  signOut as signOutApi,
  type MfaFactor,
} from "../api/auth-client";
import type { Aal, AuthStatus } from "../types";
import type { Permission } from "../model/permissions";

/**
 * 認証セッション state composable。
 *
 * provide/inject でアプリ全体で 1 インスタンスを共有する。
 * `installAuthSession(app)` を `app.use(router)` の前に呼ぶこと。
 *
 * 関連:
 *   openspec/changes/admin-login-magic-link/specs/admin-auth/spec.md
 *   openspec/changes/admin-login-magic-link/design.md (D3, D4, D14)
 *   openspec/changes/admin-staff-role/specs/admin-auth/spec.md (#418 権限の保持)
 */

export type AuthSession = {
  status: Ref<AuthStatus>;
  session: Ref<Session | null>;
  aal: Ref<Aal>;
  hasMfaFactor: Ref<boolean>;
  isAdmin: Ref<boolean | null>;
  /** AAL2 到達後に取得した権限キー。未判定は null。管理者は空でも全権限扱い */
  permissions: Ref<ReadonlySet<Permission> | null>;
  /** 管理者、または権限を 1 つ以上持つか（管理画面に入れるか） */
  hasAnyAccess: ComputedRef<boolean>;
  isAuthenticated: ComputedRef<boolean>;
  /** 権限キーを持つか。管理者は常に true、未判定は false */
  can: (permission: Permission) => boolean;
  ready: () => Promise<void>;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AUTH_SESSION_KEY: InjectionKey<AuthSession> = Symbol("AuthSession");

function createAuthSession(): AuthSession {
  const status = ref<AuthStatus>("loading");
  const session = shallowRef<Session | null>(null);
  const aal = ref<Aal>("aal1");
  const hasMfaFactor = ref<boolean>(false);
  const isAdmin = ref<boolean | null>(null);
  const permissions = shallowRef<ReadonlySet<Permission> | null>(null);
  const hasAnyAccess = computed<boolean>(
    () => isAdmin.value === true || (permissions.value?.size ?? 0) > 0,
  );
  const isAuthenticated = computed<boolean>(
    () => status.value === "authenticated",
  );

  let readyPromise: Promise<void> | null = null;

  async function evaluate(): Promise<void> {
    const current = await getSession();
    session.value = current;
    if (current === null) {
      status.value = "unauthenticated";
      aal.value = "aal1";
      hasMfaFactor.value = false;
      isAdmin.value = null;
      permissions.value = null;
      return;
    }
    const [aalResult, factors] = await Promise.all([
      getAal(),
      listMfaFactors(),
    ]);
    aal.value = aalResult.currentLevel;
    hasMfaFactor.value = hasVerifiedFactor(factors);

    if (aal.value === "aal2") {
      try {
        const mine = await fetchMyPermissions();
        isAdmin.value = mine.isAdmin;
        permissions.value = new Set(mine.permissions);
      } catch {
        isAdmin.value = false;
        permissions.value = new Set();
      }
    } else {
      // AAL1 中は権限を取得しない (D14)
      isAdmin.value = null;
      permissions.value = null;
    }
    status.value = "authenticated";
  }

  function ready(): Promise<void> {
    if (readyPromise === null) {
      readyPromise = evaluate();
    }
    return readyPromise;
  }

  async function refresh(): Promise<void> {
    await evaluate();
  }

  async function signOut(): Promise<void> {
    try {
      await signOutApi();
    } finally {
      session.value = null;
      aal.value = "aal1";
      hasMfaFactor.value = false;
      isAdmin.value = null;
      permissions.value = null;
      status.value = "unauthenticated";
    }
  }

  function can(permission: Permission): boolean {
    if (isAdmin.value === true) {
      return true;
    }
    return permissions.value?.has(permission) ?? false;
  }

  // SDK の subscribe は install 時に 1 度だけ作る
  onAuthStateChange((_event, _next) => {
    void evaluate();
  });

  return {
    status,
    session,
    aal,
    hasMfaFactor,
    isAdmin,
    permissions,
    hasAnyAccess,
    isAuthenticated,
    can,
    ready,
    refresh,
    signOut,
  };
}

function hasVerifiedFactor(factors: MfaFactor[]): boolean {
  return factors.some((f) => f.status === "verified");
}

export function installAuthSession(app: App): AuthSession {
  const instance = createAuthSession();
  app.provide(AUTH_SESSION_KEY, instance);
  return instance;
}

export function useAuthSession(): AuthSession {
  const instance = inject(AUTH_SESSION_KEY, null);
  if (instance === null) {
    throw new Error(
      "useAuthSession() must be called after installAuthSession(app).",
    );
  }
  return instance;
}

export { AUTH_SESSION_KEY };
