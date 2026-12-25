## MODIFIED Requirements

### Requirement: 残席集計の取得方法

`/events` 画面の残席バー表示用の `reserved_count` は、権限つきのイベント一覧関数（`role-permissions` capability。`event_list_view` と同一の列を返す）経由で events と同一行で取得 SHALL する。絞り込み・並び替え・ページ送り・件数取得は関数の結果に対して PostgREST のクエリで行う。クライアント側で events と reservations を別クエリして join する実装は禁止する（N+1 と RLS 漏れのリスクを回避）。

関数が権限エラー（`42501`）を返した場合、画面は Error 状態に「閲覧する権限がありません。」を表示する SHALL。

#### Scenario: 単一クエリでの取得
- **WHEN** `/events` の一覧クエリを発行
- **THEN** Supabase クライアントはイベント一覧関数を 1 回だけ呼び、各行に `reserved_count` 列が含まれる

#### Scenario: 副幹事の残席表示
- **WHEN** 副幹事が `/events` を開く
- **THEN** 各行の予約・残席バーが管理者と同じ値で表示される

### Requirement: 認証下のルート

`/events` は `events.read` を必要とする認証下のルート、`/events/new` は管理者専用の認証下のルートでなければならない（SHALL）。未認証ユーザーは `/login` に redirect、AAL1 ユーザーは `/mfa` または `/mfa/setup` に redirect、利用権限の無いユーザーは `/login?reason=not-admin` に redirect、`/events/new` に来た副幹事は `/events` に redirect される（`app-routing` の auth guard を流用）。

#### Scenario: 未認証アクセス
- **WHEN** 未認証ユーザーが `/events` にアクセス
- **THEN** `/login` にリダイレクトされる

#### Scenario: 非 admin アクセス
- **WHEN** AAL2 だが管理者でも無く権限も 1 つも無いユーザーが `/events` にアクセス
- **THEN** 自動サインアウトされ `/login?reason=not-admin` にリダイレクトされる

#### Scenario: 副幹事アクセス
- **WHEN** AAL2 の副幹事が `/events` にアクセス
- **THEN** そのまま一覧が描画される

#### Scenario: 副幹事の新規作成アクセス
- **WHEN** AAL2 の副幹事が `/events/new` にアクセス
- **THEN** `/events` にリダイレクトされる

## ADDED Requirements

### Requirement: 権限による表示制御

`/events` 画面は、`events.write` を持たない利用者に対して、ヘッダ・空状態の「新規作成」CTA と、各行（デスクトップの列・モバイルカード）の「編集」「複製」リンクを描画しない SHALL。操作列に他の要素が残らない場合、デスクトップでは操作列そのものを描画しない MUST。行クリックで詳細へ遷移する導線は権限に関わらず維持する。管理者の表示は本要件以前と変わらない。

#### Scenario: 副幹事の一覧
- **WHEN** 副幹事が `/events` を Success 状態で開く
- **THEN** 「新規作成」CTA・「編集」「複製」リンクが存在せず、行クリックで `/events/:id` へ遷移できる

#### Scenario: 副幹事の空状態
- **WHEN** 副幹事が該当イベント 0 件の `/events` を開く
- **THEN** 空状態に「新規作成」CTA が表示されない

#### Scenario: 管理者の一覧は不変
- **WHEN** 管理者が `/events` を開く
- **THEN** 「新規作成」CTA・「編集」「複製」リンクが従来どおり表示される
