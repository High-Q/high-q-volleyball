## MODIFIED Requirements

### Requirement: auth guard 実装（apps/admin のみ）

`apps/admin/src/app/router.ts` は `router.beforeEach` で auth guard を SHALL 実装する。`admin-reservation-ui-foundation` change で残された `// TODO(#84): auth guard をここに追加` コメントは本 change で除去される MUST。

各保護ルートは、必要な権限キーを route meta に宣言できる SHALL。宣言の無い保護ルートは管理者専用とする MUST（fail-closed）。本 change 時点で権限を宣言するのは `/events`（`events.read`）と `/events/:id`（`events.read`）のみで、それ以外の保護ルートは管理者専用である。

guard は以下の判定を行う:

1. `useAuthSession.ready()` を await し、Supabase session の初期復元を待つ
2. `to.meta.public === true` のルート（`/login` / `/auth/callback`）は通過。ただしログイン済み AAL2 で利用権限のある利用者が `/login` にアクセスした場合は着地先にリダイレクト（`/auth/callback` は除外）
3. 非公開ルートは未認証なら `/login` にリダイレクト
4. AAL1 状態の場合、`/mfa` / `/mfa/setup` 自体へのアクセスは通過。それ以外の保護ルートは `hasMfaFactor` の真偽に応じて `/mfa` または `/mfa/setup` にリダイレクト
5. AAL2 で、管理者でも無く権限も 1 つも無い場合は `signOut` 後 `/login?reason=not-admin` にリダイレクト
6. AAL2 で利用権限のある利用者が `/mfa` または `/mfa/setup` にアクセスしたら着地先にリダイレクト
7. AAL2 で、遷移先ルートに入れない（管理者専用ルートに管理者以外、または宣言された権限を持たない）場合は、サインアウトせず着地先にリダイレクト
8. それ以外は通過

#### Scenario: 未認証で保護ルートにアクセス

- **WHEN** 未認証ユーザーが `/`（meta.public 未設定）にアクセス
- **THEN** `/login` にリダイレクトされる

#### Scenario: AAL1 + factor 未登録で保護ルートにアクセス

- **WHEN** AAL1 + factor 未登録のユーザーが `/` にアクセス
- **THEN** `/mfa/setup` にリダイレクトされる

#### Scenario: AAL1 + factor 登録済みで保護ルートにアクセス

- **WHEN** AAL1 + factor 登録済みのユーザーが `/` にアクセス
- **THEN** `/mfa` にリダイレクトされる

#### Scenario: AAL2 admin で保護ルートにアクセス

- **WHEN** AAL2 + admin のユーザーが `/` にアクセス
- **THEN** そのままダッシュボードが描画される

#### Scenario: AAL2 で非 admin の場合

- **WHEN** AAL2 で、管理者でも無く権限も 1 つも無いユーザーが `/` にアクセス
- **THEN** 自動サインアウトされ、`/login?reason=not-admin` にリダイレクトされる

#### Scenario: AAL2 副幹事が管理者専用ルートにアクセス

- **WHEN** AAL2 + 副幹事のユーザーが `/`・`/members`・`/events/new`・`/events/:id/edit`・`/identity-documents`・`/settings` のいずれかにアクセス
- **THEN** サインアウトされず、`/events` にリダイレクトされる

#### Scenario: AAL2 副幹事がイベント詳細にアクセス

- **WHEN** AAL2 + 副幹事のユーザーが `/events/:id` にアクセス
- **THEN** そのまま描画される

#### Scenario: ログイン済み AAL2 admin が /login にアクセス

- **WHEN** AAL2 + admin のユーザーが `/login` にアクセス
- **THEN** `/` にリダイレクトされる

#### Scenario: ログイン済み AAL2 副幹事が /login にアクセス

- **WHEN** AAL2 + 副幹事のユーザーが `/login` にアクセス
- **THEN** `/events` にリダイレクトされる

#### Scenario: ログイン済み admin が /auth/callback にアクセス

- **WHEN** admin としてログイン済みのユーザーが（マジックリンク再クリック等で）`/auth/callback` にアクセス
- **THEN** guard では通過する（callback ページ内のロジックで AAL / factor 状態に応じてリダイレクトされる）
