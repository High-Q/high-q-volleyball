## MODIFIED Requirements

### Requirement: マジックリンク戻り先 `/auth/callback`

`apps/admin` は `/auth/callback` ルートを SHALL 提供する。Supabase クライアントが `detectSessionInUrl: true` で構成されているため、ページマウント時に URL hash 内のトークンが消化されてセッションが確立する。`AuthCallbackPage` は session 確立を待ち、利用権限の判定結果に応じてリダイレクト MUST する。AAL2 で利用権限がある場合の遷移先は、権限から決まる着地先（「権限による着地先」要件）とする。

#### Scenario: admin としてセッション確立
- **WHEN** マジックリンクをクリックして `/auth/callback#access_token=...` に到達し、AAL2 で管理者と判定される
- **THEN** `/`（ダッシュボード）にリダイレクトされる

#### Scenario: 副幹事としてセッション確立
- **WHEN** `/auth/callback` で AAL2 のセッションが確立し、管理者ではないが `events.read` を持つと判定される
- **THEN** `/events`（イベント一覧）にリダイレクトされる

#### Scenario: 非 admin としてセッション確立
- **WHEN** `/auth/callback` でセッションは確立したが、管理者でも無く権限も 1 つも無いと判定される
- **THEN** 自動的にサインアウトされ、`/login?reason=not-admin` にリダイレクトされる

#### Scenario: マジックリンクが期限切れ・無効
- **WHEN** `/auth/callback` でセッション確立に失敗（リンク期限切れ、トークン無効等）
- **THEN** `/login?reason=link-invalid` にリダイレクトされ、Error バナーで「リンクの有効期限が切れたか、無効です。再送信してください」が表示される

### Requirement: admin 判定（`is_admin()` RPC）

セッション確立後（AAL2 到達後）、システムは「自分の権限」を返す Supabase RPC を呼び、「管理者かどうか」と「持っている権限キーの集合」を判定 SHALL する。判定結果は `useAuthSession` の reactive state（`isAdmin` と `permissions`）にキャッシュされ、`onAuthStateChange` のたびに再評価される MUST。`useAuthSession` は権限キーを受け取り真偽を返す `can()` を提供し、管理者は常に true とする SHALL。RPC が失敗した場合は管理者でなく権限なしとして扱う MUST。クライアント側で email アロウリストやロール名の判定を直接持つことを SHALL NOT。

ログイン画面の `reason=not-admin` バナーは「このアカウントには管理画面の利用権限がありません。」と表示する SHALL。ログイン画面の説明文は、オーナー専用ではなく運営メンバー向けの表現とする。

#### Scenario: admin ユーザーの判定
- **WHEN** `members.role = 'admin'` のユーザーが AAL2 で認証される
- **THEN** `useAuthSession.isAdmin` が `true` になり、`can()` はどの権限キーでも `true` を返す

#### Scenario: 副幹事の判定
- **WHEN** 副幹事に任命された会員が AAL2 で認証される
- **THEN** `useAuthSession.isAdmin` が `false`、`permissions` が副幹事の 4 権限になり、`can('events.read')` は `true`、`can('members.read')` は `false` を返す

#### Scenario: 非 admin ユーザーの判定
- **WHEN** ロールを持たない一般会員、または `members` 行が存在しないユーザーが AAL2 で認証される
- **THEN** `useAuthSession.isAdmin` が `false`、`permissions` が空になる

#### Scenario: 権限取得の失敗
- **WHEN** 自分の権限 RPC がエラーを返す
- **THEN** `isAdmin` は `false`、`permissions` は空として扱われる

#### Scenario: ハードコードされた email を判定根拠に使うことを禁止
- **WHEN** `apps/admin` のコード全体を grep する
- **THEN** `'owner@high-q.club'` などオーナー email リテラルが認証判定ロジックに登場しない（テスト fixture や docs を除く）

### Requirement: AAL2 強制ガード

`apps/admin` の保護ルート（`meta.public !== true` のルート）は AAL2 を SHALL 必須とする。AAL1 状態でアクセスすれば、`hasMfaFactor` の有無に応じて `/mfa` または `/mfa/setup` にリダイレクト MUST される。自分の権限 RPC は AAL2 到達後にのみ呼ばれる SHALL。管理者・副幹事のどちらも二段階認証を必須とする MUST。

#### Scenario: AAL1 で保護ルートにアクセス（factor 未登録）
- **WHEN** AAL1 + factor 未登録のユーザーが `/` にアクセス
- **THEN** `/mfa/setup` にリダイレクトされる

#### Scenario: AAL1 で保護ルートにアクセス（factor 登録済み）
- **WHEN** AAL1 + factor 登録済みのユーザーが `/` にアクセス
- **THEN** `/mfa` にリダイレクトされる

#### Scenario: AAL2 admin で保護ルートにアクセス
- **WHEN** AAL2 + admin のユーザーが `/` にアクセス
- **THEN** そのまま描画される

#### Scenario: AAL2 副幹事で権限のあるルートにアクセス
- **WHEN** AAL2 + 副幹事のユーザーが `/events` にアクセス
- **THEN** そのまま描画される

#### Scenario: AAL2 非 admin で保護ルートにアクセス
- **WHEN** AAL2 で、管理者でも無く権限も 1 つも無いユーザーが `/` にアクセス
- **THEN** 自動サインアウトされ、`/login?reason=not-admin` にリダイレクトされる

#### Scenario: AAL1 中は is_admin() を呼ばない
- **WHEN** ユーザーが AAL1 状態のまま
- **THEN** 自分の権限 RPC は呼ばれず、`useAuthSession.isAdmin` と `permissions` は `null`（未判定）のまま

## ADDED Requirements

### Requirement: 権限による着地先

`apps/admin` は、ログイン直後・MFA 完了後・ログイン済みでの `/login` 再訪時・権限の無いルートへのアクセス時の遷移先を、権限から決まる着地先に SHALL 統一する。着地先は「ダッシュボード（管理者のみ）→ イベント一覧（`events.read`）」の順で、利用者が入れる最初の画面とする。着地先の解決は 1 箇所の関数に集約し、各ページが `dashboard` を直接指定しない MUST。

#### Scenario: 管理者の着地先
- **WHEN** 管理者が MFA を完了する
- **THEN** `/`（ダッシュボード）に遷移する

#### Scenario: 副幹事の着地先
- **WHEN** 副幹事が MFA を完了する
- **THEN** `/events`（イベント一覧）に遷移する
