import "vue-router";
import type { Permission } from "@/features/auth";

/**
 * apps/admin の route meta 型（#418）。
 * - title: モバイル AppBar の画面タイトル（#155）
 * - public: 未認証でも通過するルート
 * - permission: 入るのに必要な権限。宣言が無い保護ルートは管理者専用
 */
declare module "vue-router" {
  interface RouteMeta {
    title?: string;
    public?: boolean;
    permission?: Permission;
  }
}
