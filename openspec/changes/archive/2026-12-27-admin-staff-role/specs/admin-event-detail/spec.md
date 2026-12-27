## MODIFIED Requirements

### Requirement: 取得方法の単一性（クライアント join 禁止）

参加者一覧と StatCard 集計は MUST それぞれ権限つき取得関数（イベント詳細関数 / 参加者関数。`role-permissions` capability）経由で取得 SHALL。両関数はそれぞれ `event_detail_view` / `event_participants_view` と同一の列を返す。クライアント側で events × reservations × members を join するクエリ実装は禁止する（N+1 と RLS 漏れリスクを回避）。管理者・副幹事は同じ関数を使い、権限による違いはメールの有無だけとする MUST。

`is_first_time` フラグは MUST 関数（ビュー）側で計算済みの列として返り、クライアント側で別 fetch して導出してはならない。

関数が権限エラー（`42501`）を返した場合、画面は Error 状態に「閲覧する権限がありません。」を表示する SHALL。

#### Scenario: ヘッダ取得の単一クエリ
- **WHEN** EventDetailPage がマウントされる
- **THEN** Supabase クライアントはイベント詳細関数を id 指定で 1 回呼び、StatCard の 4 統計を含む 1 行を取得する

#### Scenario: 参加者一覧の単一クエリ
- **WHEN** 参加者一覧が描画される
- **THEN** Supabase クライアントは参加者関数を event_id 指定で 1 回呼び、`is_first_time` を含む全列を取得する

#### Scenario: 権限エラー
- **WHEN** 閲覧中に副幹事を解除された利用者が詳細を再取得する
- **THEN** Error 状態に「閲覧する権限がありません。」が表示される

### Requirement: 個別チェックイントグル（Switch / Toggle UI）

`EventParticipantsTable` の各行のチェックイン Switch は MUST 押下（クリック / タップ / Space / Enter）で以下の挙動を取る:

1. UI の Switch slider を即座にトグル（optimistic 反映）+ 隣接テキスト「未 / 済」も即座に切替
2. 権限つきのチェックイン関数（`role-permissions` capability）を Supabase で呼ぶ。関数は次の条件で状態とチェックイン時刻だけを更新し、更新件数を返す
   - 未 → 済: `status = 'attended', checked_in_at = now()`、対象は `status = 'reserved' and checked_in_at is null` の行のみ（多重 UPDATE 防御）
   - 済 → 未: `status = 'reserved', checked_in_at = null`、対象は `status = 'attended'` の行のみ
   - 更新件数 0 は `ALREADY_UPDATED`、権限エラー（`42501`）は `PERMISSION_DENIED` として扱う
3. UI 反映: StatCard のチェックイン済カウントを `±(1 + guest_count)` で optimistic 反映 → mutation 完了 (await) 後に参加者関数 + イベント詳細関数を順に再取得して真値で同期。`requestSeq` ガードにより並列 mutation でも古い refetch 結果は捨てられ、複数 admin の同時操作にも整合する
4. 失敗時: UI の Switch を元の状態に戻す（slider と隣接テキスト両方）+ Toast でエラー表示（「チェックイン更新に失敗しました」。`PERMISSION_DENIED` は「操作権限がありません。」）
5. 同 reservation_id への in-flight mutation が既にある場合は二重発火を防ぐ（クライアント側 `inFlight` Set）。in-flight 中は Switch を `disabled` 状態（`aria-busy="true"`）にする

`reservations.checkin` を持たない利用者には、Switch の代わりにチェックイン状態（「済」「未」）を読み取り表示する SHALL。

`CheckinToggle` コンポーネントは MUST 以下の WAI-ARIA 仕様に準拠 SHALL:

- ルート要素: `role="switch"` + `aria-checked="true|false"` + `aria-label="<member名> のチェックイン"` + `tabindex="0"`
- キーボード: Space / Enter で toggle、Tab で次のフォーカス対象へ
- in-flight 中: `aria-busy="true"` + `aria-disabled="true"` + 視覚的に半透明
- アニメーション: slider 移動 transition 150ms、`@media (prefers-reduced-motion: reduce)` の時は 0ms

#### Scenario: 未 → 済 の正常系（クリック操作）
- **WHEN** 未チェックインの行の Switch をクリックし、チェックイン関数が更新件数 1 を返す
- **THEN** Switch が ON 状態（slider 右・緑・テキスト「済」）に変わり、`aria-checked="true"` になり、StatCard のチェックイン済カウントが +1 される

#### Scenario: 済 → 未 の正常系
- **WHEN** チェックイン済の行の Switch をクリックし、チェックイン関数が更新件数 1 を返す
- **THEN** Switch が OFF 状態（slider 左・グレー・テキスト「未」）に変わり、`aria-checked="false"` になり、StatCard のチェックイン済カウントが -1 される

#### Scenario: 副幹事のチェックイン
- **WHEN** 副幹事が未チェックインの行の Switch をクリックする
- **THEN** 管理者と同じく ON 状態に変わり、StatCard が更新される

#### Scenario: キーボードでの操作
- **WHEN** Switch にフォーカスがある状態で Space キーを押下
- **THEN** クリックと同じく toggle 挙動が発火する

#### Scenario: UPDATE 失敗時のロールバック
- **WHEN** Switch 押下後のチェックイン関数がネットワークエラーで失敗
- **THEN** UI の Switch が元の状態（slider 位置 + 隣接テキスト + `aria-checked`）に戻り、Toast「チェックイン更新に失敗しました」が表示される

#### Scenario: 権限エラー時のロールバック
- **WHEN** 閲覧中に副幹事を解除された利用者が Switch を押し、関数が権限エラーを返す
- **THEN** Switch が元の状態に戻り、Toast「操作権限がありません。」が表示される

#### Scenario: 多重 UPDATE 防御
- **WHEN** 同一行の Switch を連打（mutation が in-flight 中）
- **THEN** 2 回目以降のクリックは無視される（client side ガード）。in-flight 中の Switch は `aria-busy="true"` + 視覚的に半透明。既に DB 側に到達した重複呼び出しは条件不一致で 0 行更新となり、データ整合性は保たれる

## ADDED Requirements

### Requirement: 権限による表示制御

イベント詳細画面は、利用者の権限（`admin-auth` capability の `can()`）に応じて次の要素を出し分ける SHALL。権限が無い要素は DOM に描画しない MUST（disabled 表示にしない）。管理者は全権限を持つため、表示は本要件以前と変わらない。

| 要素 | 必要な権限 | 権限が無い時 |
|---|---|---|
| TopBar の「編集」 | `events.write` | 描画しない |
| TopBar の「告知文をコピー」 | `announcements.copy` | 描画しない（ダイアログも組み込まない） |
| 参加者のメール列（デスクトップの列・モバイルカードの行） | `members.contact.read` | 列・行ごと描画しない |
| 氏名から会員詳細シートを開くボタン | `members.read` | 氏名・ニックネームをプレーンテキストで表示する |
| 会員詳細シート（`?detail=`） | `members.read` | ページに組み込まず、`?detail=` があっても開かない |
| キャンセル代行ボタン | `reservations.cancel` | 描画しない |
| チェックイン Switch | `reservations.checkin` | 「済」「未」を読み取り表示する |
| 同伴数の増減 | `reservations.guest_count.update` | 同伴数を読み取り表示する |

参加者の絞り込み検索は、メールが NULL の行ではメールを照合対象にしない MUST。キャンセル待ちタブは従来どおり閲覧のみとする。

#### Scenario: 副幹事の参加者一覧
- **WHEN** 副幹事が参加者 1 名以上のイベント詳細を開く
- **THEN** 氏名・ニックネーム・経験・同伴数の増減・予約日時・チェックイン Switch が表示され、メール列・キャンセル代行ボタンは存在せず、氏名はボタンではない

#### Scenario: 副幹事の TopBar
- **WHEN** 副幹事がイベント詳細を開く
- **THEN** 「編集」と「告知文をコピー」が存在しない

#### Scenario: 副幹事が ?detail= を直打ち
- **WHEN** 副幹事が `/events/<eventId>?detail=<memberId>` を開く
- **THEN** イベント詳細は描画されるが、会員詳細シートは開かない

#### Scenario: 副幹事のモバイル表示
- **WHEN** 副幹事が画面幅 375px で参加者一覧を開く
- **THEN** カードにメール行とキャンセル代行ボタンが無く、他の項目は従来どおり表示される

#### Scenario: 管理者の表示は不変
- **WHEN** 管理者がイベント詳細を開く
- **THEN** 編集・告知文コピー・メール列・氏名ボタン・キャンセル代行・チェックイン・同伴数の増減がすべて従来どおり表示される
