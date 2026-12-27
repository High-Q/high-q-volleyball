# admin-auth Specification

## Purpose
TBD - created by archiving change admin-login-magic-link. Update Purpose after archive.
## Requirements
### Requirement: マジックリンク送信フロー

`apps/admin` の `/login` ページは、ユーザーが入力したメールアドレスに対して Supabase Auth の `signInWithOtp` を呼び、マジックリンクメールを送信 SHALL する。送信時は `shouldCreateUser: false` を指定し、`emailRedirectTo` は `window.location.origin + '/auth/callback'` とする。

#### Scenario: 有効なメールでマジックリンクを送信
- **WHEN** ユーザーが `/login` で `owner@high-q.club` を入力し「マジックリンクを送る」を押す
- **THEN** `supabase.auth.signInWithOtp` が `{ email: 'owner@high-q.club', options: { shouldCreateUser: false, emailRedirectTo: 'http://<host>/auth/callback' } }` で呼ばれる

#### Scenario: 空のメールで送信を試みる
- **WHEN** メール入力が空のまま CTA を押す
- **THEN** API は呼ばれず、Error 状態で「メールアドレスを入力してください」が表示される

#### Scenario: 形式不正のメール
- **WHEN** `not-an-email` のような形式不正なメールで CTA を押す
- **THEN** API は呼ばれず、Error 状態で「メールアドレスの形式が正しくありません」が表示される

### Requirement: 4 状態 UI

`/login` ページは Empty / Loading / Success / Error の 4 状態を持ち、各状態で表示要素が明確に切り替わる SHALL。

#### Scenario: Empty 状態（初期表示）
- **WHEN** `/login` に初回アクセスする
- **THEN** メール入力フォームと「マジックリンクを送る」CTA が表示され、CTA は活性

#### Scenario: Loading 状態（送信中）
- **WHEN** CTA を押し、API レスポンス到達前
- **THEN** CTA は無効化され、ラベルが「送信中…」または同等の表現に切り替わる

#### Scenario: Success 状態（送信成功）
- **WHEN** `signInWithOtp` が解決（エラーなし）
- **THEN** フォームが「<入力メール> 宛にメールを送信しました。リンクをクリックしてください」のメッセージに置き換わり、「別のメールアドレスを使う」リンクで Empty 状態に戻れる

#### Scenario: Error 状態（API エラー）
- **WHEN** `signInWithOtp` がエラーを返す
- **THEN** フォームの上にエラーバナーが表示され、CTA は再活性、入力値は保持される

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

### Requirement: セッション復元

ブラウザ再訪時、Supabase の `localStorage` 永続セッションから自動復元され、`useAuthSession` が判定結果を更新するまで guard は遷移を保留 SHALL する。

#### Scenario: 既ログイン状態でリロード
- **WHEN** admin としてログイン済みのブラウザで `/` をリロード
- **THEN** ロード完了後そのまま `/` が描画される（`/login` への一瞬のリダイレクトが起きない）

#### Scenario: セッション切れ後のアクセス
- **WHEN** session の有効期限が切れた状態（refresh token 失敗）で `/` にアクセス
- **THEN** `/login` にリダイレクトされる

### Requirement: ログアウト

`useAuthSession.signOut()` は `supabase.auth.signOut()` を呼び、ローカル state（session / isAdmin）をクリア SHALL する。サインアウト後、保護ルートにアクセスすれば `/login` にリダイレクト MUST。

#### Scenario: 明示的サインアウト
- **WHEN** ログイン済みユーザーが `signOut()` を呼ぶ
- **THEN** session / isAdmin がクリアされ、保護ルート（例: `/`）にアクセスすると `/login` にリダイレクトされる

### Requirement: マジックリンク有効期限 15 分

マジックリンクの有効期限は 15 分（900 秒）SHALL。これは Supabase Dashboard 側で設定する運用要件であり、コード上の挙動としてはリンク無効時に `link-invalid` reason で `/login` に戻る。

#### Scenario: 期限切れリンクの挙動
- **WHEN** 15 分以上経過したマジックリンクをクリックして `/auth/callback` に到達
- **THEN** session 確立に失敗し、`/login?reason=link-invalid` にリダイレクトされる

### Requirement: E2E から本番 Supabase へ通信が届かないこと

`apps/admin` の E2E (Playwright) は SHALL 本番 Supabase に対して 1 本も HTTP リクエストを送らない。多層防御を MUST 実装する:

- E2E env (`.env.e2e` 等) は `VITE_SUPABASE_URL` を DNS 解決不可なドメイン (例: `https://e2e-dummy.invalid`) とする
- Playwright global setup は `VITE_SUPABASE_URL` に `.supabase.co` が含まれていたら fail-fast で全テスト中止
- 各テスト fixture は `page.route('**/auth/v1/**', ...)` / `page.route('**/rest/v1/**', ...)` / `page.route('**/storage/v1/**', ...)` で Supabase 全 API パスを mock
- 未マッチの HTTP は `page.route('**/*', route => route.abort())` で全 abort

#### Scenario: env 誤注入の即時検知
- **WHEN** E2E ジョブで `VITE_SUPABASE_URL=https://xxx.supabase.co` のように本番値が誤って渡される
- **THEN** Playwright global setup の assertion により全テストが中止される

#### Scenario: 未マッチ HTTP の遮断
- **WHEN** E2E 中に Supabase 以外の予期しない外部 URL へリクエストが発生
- **THEN** `route.abort()` により遮断される

#### Scenario: CI 運用
- **WHEN** GitHub Actions の E2E ジョブを実行
- **THEN** 本番 Supabase の secrets は環境変数として渡されない（CI 設定で意図的に分離）

### Requirement: features/auth スライスの Public API

`apps/admin/src/features/auth/index.ts` は `useAuthSession` / `useSendMagicLink` / `useSignOut` / `useMfaEnrollment` / `useMfaChallenge` / `useIdleTimeout` / `installAuthSession` / 関連型を export SHALL する。他レイヤーは内部の `composables/` や `api/` を直接 import SHALL NOT。

#### Scenario: 適切な Public API 経由の import
- **WHEN** `apps/admin` の他レイヤーが auth feature を利用する
- **THEN** `import { useAuthSession } from '@/features/auth'` のように index 経由で import する

### Requirement: TOTP MFA Enrollment（初回登録）

`apps/admin` は admin ユーザーが初回ログイン時に TOTP factor を登録する画面 `/mfa/setup` を SHALL 提供する。AAL1 状態で MFA factor が未登録（`hasMfaFactor === false`）のユーザーが保護ルートにアクセスすると、guard により `/mfa/setup` にリダイレクト MUST される。

`MfaSetupPage` は以下の流れで TOTP factor を登録する:

1. マウント時に `supabase.auth.mfa.enroll({ factorType: 'totp' })` を呼び、`{ id, totp: { qr_code, secret, uri } }` を取得
2. QR コード（svg 文字列）と secret テキストを表示し、認証アプリでのスキャンを案内
3. ユーザーが認証アプリの 6 桁を入力 → `mfa.challenge({ factorId })` → `mfa.verify({ factorId, challengeId, code })`
4. verify 成功で AAL2 に到達、`/`（home）にリダイレクト

#### Scenario: factor 未登録の admin が保護ルートにアクセス
- **WHEN** AAL1 状態で MFA factor が未登録のユーザーが `/` にアクセス
- **THEN** `/mfa/setup` にリダイレクトされ、QR コードと 6 桁入力欄が表示される

#### Scenario: 正しいコードで verify 成功
- **WHEN** ユーザーが認証アプリで生成した正しい 6 桁コードを入力
- **THEN** `mfa.verify` が成功し、AAL2 に到達して `/` にリダイレクトされる

#### Scenario: 誤ったコードで verify 失敗
- **WHEN** ユーザーが誤った 6 桁コードを入力
- **THEN** Error 状態で「コードが正しくありません」が表示され、入力欄はクリアされて再入力可能

#### Scenario: 4 状態 UI
- **WHEN** `/mfa/setup` を遷移する
- **THEN** Empty（QR コード + 入力欄）/ Loading（verify 中の spinner / disabled 入力）/ Success（成功表示 → 自動遷移）/ Error（バナー + 再入力可）の 4 状態が明示される

### Requirement: TOTP MFA Challenge（既存 factor で再認証）

`apps/admin` は既に TOTP factor を登録済みの admin が再ログインする際の認証画面 `/mfa` を SHALL 提供する。AAL1 状態で MFA factor 登録済み（`hasMfaFactor === true`）のユーザーが保護ルートにアクセスすると、guard により `/mfa` にリダイレクト MUST される。

`MfaChallengePage` は以下の流れで factor を検証する:

1. マウント時に `supabase.auth.mfa.listFactors()` で factor を取得し、`mfa.challenge({ factorId })` を呼ぶ
2. ユーザーが認証アプリの 6 桁を入力 → `mfa.verify({ factorId, challengeId, code })`
3. verify 成功で AAL2 に到達、`/`（または初期到達ルート）にリダイレクト

#### Scenario: 登録済み factor を持つ admin が保護ルートにアクセス
- **WHEN** AAL1 状態で MFA factor 登録済みのユーザーが `/` にアクセス
- **THEN** `/mfa` にリダイレクトされ、6 桁入力欄が表示される

#### Scenario: 正しいコードで verify 成功
- **WHEN** ユーザーが認証アプリで生成した正しい 6 桁コードを入力
- **THEN** `mfa.verify` が成功し、AAL2 に到達して `/` にリダイレクトされる

#### Scenario: 誤ったコードで verify 失敗
- **WHEN** ユーザーが誤った 6 桁コードを入力
- **THEN** Error 状態で「コードが正しくありません」が表示され、入力欄はクリアされて再入力可能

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

### Requirement: TOTP factor 紛失時の運用

`apps/admin` のコード上では TOTP factor 削除機能を SHALL NOT 実装する（オーナーが factor 紛失時にログインできなくなった場合の運用は Supabase Dashboard で factor 削除 → 次回ログインで再 setup）。リカバリーコード生成も MVP1 では実装しない。

#### Scenario: コードに factor 削除 API が存在しない
- **WHEN** `apps/admin` のコード全体を grep する
- **THEN** `mfa.unenroll` の呼び出しが `auth-client.ts` 含めて存在しない

### Requirement: JWT 1 時間 + クライアント側 idle timeout 3 時間

セッションの JWT 有効期限は 1 時間（3600 秒）SHALL とする。これは Supabase Auth の `jwt_expiry` 設定で規定され、クライアントは `autoRefreshToken: true` により refresh token から自動更新する。

加えて、`apps/admin` はクライアント側で **idle timeout 3 時間** を MUST 実装する: 最後のユーザー操作 (`mousedown` / `keydown` / `touchstart` / `scroll` のいずれか) から 3 時間 (10,800,000 ms) 経過で `useAuthSession.signOut()` を呼ぶ。Supabase Auth のサーバ側 `inactivity_timeout` は Pro プラン限定機能のため本 capability では SHALL NOT 依存する (将来 Pro 昇格時にサーバ側移行する change を別途起こす想定)。

#### Scenario: アクティブ操作中はサインアウトされない
- **WHEN** admin ユーザーが定期的にクリック・キー入力・タッチ・スクロールを行っている
- **THEN** idle timer がリセットされ続け、サインアウトされない

#### Scenario: 3 時間放置で auto signOut
- **WHEN** admin ユーザーが 3 時間 (10,800,000 ms) 一切の `mousedown` / `keydown` / `touchstart` / `scroll` イベントを発生させない
- **THEN** `signOut` が呼ばれ、保護ルートにアクセスすれば `/login` にリダイレクトされる

#### Scenario: JWT 自動更新
- **WHEN** admin ユーザーがアクティブな状態で 1 時間以上操作を続ける
- **THEN** Supabase SDK が refresh token から JWT を自動更新し、ユーザーは再ログインを求められない

#### Scenario: クライアント側 idle timer の起動
- **WHEN** `apps/admin` が起動する
- **THEN** `main.ts` で `useIdleTimeout()` が `start(() => signOut())` 付きで呼ばれており、document level のイベントリスナーが登録されている

### Requirement: ログイン画面のレスポンシブレイアウト

ログイン画面（`/login`）は MUST デスクトップ（≥ `md`）で「左ブランド帯 + 右フォーム」の 2 カラム、モバイル（< `md`）で縦積みになる。モバイルではブランドを上部の細い帯に圧縮し、装飾コピーは非表示にして、フォームを全幅で表示する SHALL。MFA（`/mfa` / `/mfa/setup`）および `/auth/callback` の各画面は MUST モバイル幅でも中央寄せのフォームが横スクロールなしで収まる。

ログイン / MFA / auth-callback は公開ルートのため、`admin-responsive-shell` のサイドバー / ドロワーは MUST 表示しない。着色は HQ デザイントークン経由のみとする SHALL。

#### Scenario: モバイルでログインが縦積みになる
- **WHEN** 画面幅 375px で `/login` を開く
- **THEN** ブランド帯とフォームが縦積みで表示され、フォームは全幅、横スクロールは発生しない。装飾コピーは非表示になる

#### Scenario: デスクトップは 2 カラムを維持
- **WHEN** 画面幅 1280px で `/login` を開く
- **THEN** 左ブランド帯 + 右フォームの 2 カラムが表示される

#### Scenario: 公開ルートにシェルが出ない
- **WHEN** 任意の画面幅で `/login` / `/mfa` / `/auth/callback` を開く
- **THEN** サイドバー / アプリバー / ドロワーは表示されない

### Requirement: 権限による着地先

`apps/admin` は、ログイン直後・MFA 完了後・ログイン済みでの `/login` 再訪時・権限の無いルートへのアクセス時の遷移先を、権限から決まる着地先に SHALL 統一する。着地先は「ダッシュボード（管理者のみ）→ イベント一覧（`events.read`）」の順で、利用者が入れる最初の画面とする。着地先の解決は 1 箇所の関数に集約し、各ページが `dashboard` を直接指定しない MUST。

#### Scenario: 管理者の着地先
- **WHEN** 管理者が MFA を完了する
- **THEN** `/`（ダッシュボード）に遷移する

#### Scenario: 副幹事の着地先
- **WHEN** 副幹事が MFA を完了する
- **THEN** `/events`（イベント一覧）に遷移する

