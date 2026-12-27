# role-permissions Specification

## Purpose
TBD - created by archiving change admin-staff-role. Update Purpose after archive.
## Requirements
### Requirement: ロール・権限・割り当ての表

システムは、管理者以外の運営ロールを表現するために、次の 4 表を SHALL 持つ。いずれも RLS を有効化し、anon / authenticated / service_role の 3 ロールへ明示 GRANT（anon は全権限 revoke）を行う MUST。

- **権限**: 権限キー（主キー）と説明。管理画面と DB 関数が参照する権限の一覧
- **ロール**: ロール id・ロールキー（一意）・表示名・説明（そのロールで何ができるか。会員詳細シートの一覧に表示）
- **ロールと権限の対応**: ロール × 権限キー（複合主キー）
- **会員へのロール割り当て**: 会員 × ロール（複合主キー）、任命した会員・任命日時。会員が削除されると割り当ても連鎖削除される MUST

初期データとして、権限に次の 10 キーを、ロールに副幹事（表示名「副幹事」・説明「イベントの閲覧・参加者の確認・チェックイン・同伴数の変更」）を、副幹事に `events.read` / `participants.read` / `reservations.checkin` / `reservations.guest_count.update` の 4 権限を SHALL 登録する:
`events.read` / `events.write` / `participants.read` / `members.read` / `members.contact.read` / `reservations.checkin` / `reservations.guest_count.update` / `reservations.cancel` / `announcements.copy` / `roles.assign`

管理者（`members.role = 'admin'`）は割り当て表を介さず全権限を持つ組み込みロールとして扱い、`members.role` と `is_admin()` の定義は変更しない MUST。

#### Scenario: 初期データ
- **WHEN** migration 適用直後に権限・ロール・対応の表を管理者で参照する
- **THEN** 権限は 10 キー、ロールは副幹事 1 行（説明あり）、副幹事の権限は 4 キーである

#### Scenario: 退会で割り当てが消える
- **WHEN** 副幹事に任命されている会員が退会し、会員行が削除される
- **THEN** その会員のロール割り当て行も削除される

### Requirement: ロール関連表の RLS

権限・ロール・ロールと権限の対応の 3 表は、authenticated の管理者だけが SELECT でき、INSERT / UPDATE / DELETE のポリシーを持たない SHALL（内容は migration で管理する）。

会員へのロール割り当て表は、authenticated の管理者だけが SELECT / INSERT / DELETE でき、UPDATE のポリシーを持たない SHALL。INSERT は対象会員が管理者でない場合に限る MUST。副幹事・一般会員は割り当て表を読み書きできない MUST（自己昇格の経路を作らない）。

#### Scenario: 副幹事は割り当て表を読めない
- **WHEN** 副幹事が会員へのロール割り当て表を SELECT する
- **THEN** 0 行が返る

#### Scenario: 一般会員は自分を任命できない
- **WHEN** 一般会員が自分を副幹事とする行を割り当て表に INSERT する
- **THEN** RLS により拒否される

#### Scenario: 管理者は管理者を割り当て対象にできない
- **WHEN** 管理者が管理者の会員を副幹事とする行を INSERT する
- **THEN** RLS の WITH CHECK により拒否される

#### Scenario: 管理者による任命と解除
- **WHEN** 管理者が一般会員を副幹事とする行を INSERT し、その後 DELETE する
- **THEN** どちらも成功する

### Requirement: 権限判定関数と自分の権限関数

システムは、引数の権限キーについて「呼び出した人が管理者である、または割り当てられたロールのいずれかがその権限を持つ」場合に true を返す権限判定関数を SHALL 提供する。

また、呼び出した人について「管理者かどうか」と「持っている権限キーの一覧」を返す関数を SHALL 提供する。管理者には権限表の全キーを返す MUST。

両関数は SECURITY DEFINER・`search_path` 固定とし、EXECUTE は `authenticated` のみに付与する（`public` / `anon` から revoke）MUST。判定は `auth.uid()` のみを根拠とし、会員 id を引数に取らない MUST。

#### Scenario: 副幹事の権限
- **WHEN** 副幹事が自分の権限関数を呼ぶ
- **THEN** 管理者ではなく、権限は `events.read` / `participants.read` / `reservations.checkin` / `reservations.guest_count.update` の 4 つが返る

#### Scenario: 管理者の権限
- **WHEN** 管理者が自分の権限関数を呼ぶ
- **THEN** 管理者であり、権限表の全キーが返る

#### Scenario: 一般会員の権限
- **WHEN** 一般会員が自分の権限関数を呼ぶ
- **THEN** 管理者ではなく、権限は空である

### Requirement: 権限つきのイベント・参加者取得関数

システムは、管理画面のイベント一覧・イベント詳細・参加者（キャンセル待ちを含む）を返す SECURITY DEFINER 関数を SHALL 提供する。

- イベント一覧・詳細の関数は `events.read`、参加者の関数は `participants.read` を要求し、満たさない呼び出しは権限エラー（SQLSTATE `42501`）を返す MUST
- 返す列と集計は、それぞれ `event_list_view` / `event_detail_view` / `event_participants_view` と同一とする MUST（関数内で既存ビューを読み、定義を二重に持たない）
- 参加者のメールは、呼び出した人が `members.contact.read` を持つ場合のみ値を返し、それ以外は NULL を返す MUST
- イベント一覧の関数は行の集合を返し、PostgREST の絞り込み・並び替え・ページ送り・件数取得をそのまま適用できる SHALL
- EXECUTE は `authenticated` のみ（`public` / `anon` から revoke）MUST

所有者権限で全件集計するビュー（`security_invoker = false`）は使わない MUST。

#### Scenario: 副幹事の集計は管理者と一致する
- **WHEN** 副幹事と管理者が同じイベントの一覧・詳細関数を呼ぶ
- **THEN** 予約人数・チェックイン人数・キャンセル待ち人数・初回人数が一致する

#### Scenario: 副幹事にはメールが返らない
- **WHEN** 副幹事が参加者関数を呼ぶ
- **THEN** 各行に氏名・ニックネーム・経験・初回・同伴数・状態・チェックイン時刻・予約日時が含まれ、メールは NULL である

#### Scenario: 管理者にはメールが返る
- **WHEN** 管理者が参加者関数を呼ぶ
- **THEN** 退会済み会員以外の行のメールに値が入っている

#### Scenario: 一般会員は呼べない
- **WHEN** 一般会員が一覧・詳細・参加者の関数を呼ぶ
- **THEN** 権限エラー（`42501`）が返る

#### Scenario: anon は呼べない
- **WHEN** 未ログインで関数を呼ぶ
- **THEN** EXECUTE 権限が無く拒否される

### Requirement: 権限つきのチェックイン・同伴数操作関数

システムは、チェックイン切替と同伴数変更を行う SECURITY DEFINER 関数を SHALL 提供する。

- チェックイン関数は `reservations.checkin` を要求し、状態とチェックイン時刻だけを更新する MUST。未 → 済は「予約済かつ未チェックイン」の行だけを「出席・現在時刻」に、済 → 未は「出席」の行だけを「予約済・時刻なし」に更新し、更新件数（0 または 1）を返す
- 同伴数関数は `reservations.guest_count.update` を要求し、同伴数だけを更新する MUST。範囲は既存の表制約（0〜5）で守る
- 権限を満たさない呼び出しは権限エラー（`42501`）を返す MUST
- EXECUTE は `authenticated` のみ MUST

副幹事に予約表の UPDATE / SELECT の RLS を広げない MUST。副幹事が予約表を直接 UPDATE（キャンセル等）しても、既存 RLS により他人の行は 0 件更新となる。

#### Scenario: 副幹事のチェックイン
- **WHEN** 副幹事が予約済・未チェックインの予約に対してチェックイン関数（済にする）を呼ぶ
- **THEN** 状態が出席になり、チェックイン時刻が入り、更新件数 1 が返る

#### Scenario: 二重チェックイン
- **WHEN** すでに出席の予約に対して、チェックイン関数（済にする）を呼ぶ
- **THEN** 更新件数 0 が返り、行は変わらない

#### Scenario: 副幹事の同伴数変更
- **WHEN** 副幹事が同伴数関数で同伴数を 2 にする
- **THEN** 同伴数だけが 2 に更新され、状態・メモ等は変わらない

#### Scenario: 副幹事は直接キャンセルできない
- **WHEN** 副幹事が他人の予約を予約表への直接 UPDATE でキャンセルにする
- **THEN** 0 件更新となり、予約は変わらない

#### Scenario: 一般会員は操作関数を呼べない
- **WHEN** 一般会員がチェックイン関数・同伴数関数を呼ぶ
- **THEN** 権限エラー（`42501`）が返る

### Requirement: 副幹事のデータ境界

副幹事は、会員のメール・電話・生年月日・運営メモ、予約メモ・予約時電話番号、本人確認書類に、画面・API のいずれの経路でもアクセスできない MUST。既存の会員表・予約表・本人確認書類表・Storage の RLS は変更しない MUST。

#### Scenario: 会員表を直接読めない
- **WHEN** 副幹事が会員表を SELECT する
- **THEN** 自分の行以外は返らない

#### Scenario: 予約表を直接読めない
- **WHEN** 副幹事が予約表を SELECT する
- **THEN** 自分の予約以外は返らない

#### Scenario: 管理者専用の書き込みは拒否される
- **WHEN** 副幹事がイベントを UPDATE する
- **THEN** 既存 RLS により 0 件更新となる

### Requirement: 会員一覧ビューのロール名

`member_list_view` は、会員に割り当てられたロールの表示名の配列を返す列を末尾に SHALL 持つ。`security_invoker = true` は維持する MUST（割り当て表は管理者のみ読めるため、管理者には実値が返る）。

#### Scenario: 副幹事のロール名
- **WHEN** 管理者が副幹事の会員の会員一覧行を取得する
- **THEN** ロール名の配列に「副幹事」が含まれる

#### Scenario: ロールなし
- **WHEN** 管理者がロールの無い会員の会員一覧行を取得する
- **THEN** ロール名の配列は空である

### Requirement: ロール・権限の検証 SQL

`supabase/tests/` に、anon / 一般会員 / 副幹事 / 管理者のロールを切り替えて本 capability の要件を確認する検証 SQL を SHALL 置く。検証用データはマーカー付きで投入し、終了時に巻き戻す MUST。結果は期待値と実値の一覧で返す。

#### Scenario: 検証 SQL の実行
- **WHEN** dev に対して `supabase db query --linked --file` で検証 SQL を実行する
- **THEN** すべての行で期待値と実値が一致する

