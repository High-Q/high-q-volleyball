# Tasks: 副幹事ロール（admin-staff-role）

> **承認ゲート**: Design が承認済みであること。DB・権限ロジック・データ層は TDD（RED→GREEN→REFACTOR）。UI の出し分けが連続するタスクはテスト／ビルドを最終確認でまとめて実行（CLAUDE.md「Apply 中のテスト・ビルド実行ルール」）。テストは `pnpm -r test` で走らせる（ルート直の `vitest run` は使わない）。
> コミット粒度: 原則 1 セクション = 1 コミット。

## 進捗

- 完了: 43 / 44 タスク

---

## 0. Setup

- [x] 0.1 ブランチ `feature/418-sub-organizer-role` で作業していることを確認する（作成済み）

## 1. DB: ロール・権限の表と RLS

- [x] 1.1 `supabase/templates/new_table.sql` を出発点に `supabase/migrations/20261226000000_role_permissions.sql` を作る。表: `public.permissions`（`key text pk`・`description text not null`・`created_at`）/ `public.roles`（`id uuid pk`・`key text unique not null`（英小文字とアンダースコアの CHECK）・`name text not null`・`created_at`・`updated_at` + updated_at トリガー）/ `public.role_permissions`（`role_id → roles on delete cascade`・`permission_key → permissions on delete cascade`・複合 pk）/ `public.member_roles`（`member_id → members on delete cascade`・`role_id → roles on delete restrict`・`assigned_by → members on delete set null`・`created_at`・複合 pk）。各表に `comment on table`。
- [x] 1.2 RLS 有効化 + ポリシー: `permissions` / `roles` / `role_permissions` は `select to authenticated using (public.is_admin())` のみ。`member_roles` は `select` / `delete` が `to authenticated using (public.is_admin())`、`insert` が `to authenticated with check (public.is_admin() and not exists (select 1 from public.members m where m.id = member_id and m.role = 'admin'))`。UPDATE ポリシーは作らない。
- [x] 1.3 明示 GRANT: 4 表とも `revoke all ... from anon`。authenticated は `permissions` / `roles` / `role_permissions` に `select`、`member_roles` に `select, insert, delete`。service_role は 4 表に `select, insert, update, delete`。
- [x] 1.4 seed: 権限 10 キー（`events.read` / `events.write` / `participants.read` / `members.read` / `members.contact.read` / `reservations.checkin` / `reservations.guest_count.update` / `reservations.cancel` / `announcements.copy` / `roles.assign`、説明は日本語）、ロール `staff`（表示名「副幹事」）、`staff` に `events.read` / `participants.read` / `reservations.checkin` / `reservations.guest_count.update`。`on conflict do nothing` で再実行に耐える形にする。
- [x] 1.5 `-- ROLLBACK:` コメント（関数・ビュー列・4 表を逆順に drop）を入れる。

## 2. DB: 権限判定と権限つき関数

- [x] 2.1 `public.has_permission(p_permission text) returns boolean`（sql / stable / security definer / `set search_path = public`）: `public.is_admin() or exists (member_roles × role_permissions で auth.uid() かつ permission_key = p_permission)`。
- [x] 2.2 `public.get_my_permissions() returns table(is_admin boolean, permissions text[])`: 管理者は `permissions` 全キー、それ以外は割り当てロールの権限キー（重複なし・昇順）。未ログインは `false, '{}'`。
- [x] 2.3 `public.admin_list_events() returns setof public.event_list_view`（plpgsql / security definer / search_path 固定）: `has_permission('events.read')` でなければ `raise exception using errcode = '42501'`、通れば `return query select * from public.event_list_view`。
- [x] 2.4 `public.admin_get_event_detail(p_event_id uuid) returns setof public.event_detail_view`: `events.read` ゲート、`where id = p_event_id`。
- [x] 2.5 `public.admin_list_event_participants(p_event_id uuid) returns setof public.event_participants_view`: `participants.read` ゲート、ビューの列順どおりに select し、`email` だけ `case when public.has_permission('members.contact.read') then email end` に置き換える。
- [x] 2.6 `public.admin_set_reservation_checkin(p_reservation_id uuid, p_checked_in boolean) returns integer`: `reservations.checkin` ゲート。true は `status='attended', checked_in_at=now()` を `status='reserved' and checked_in_at is null` の行へ、false は `status='reserved', checked_in_at=null` を `status='attended'` の行へ。`get diagnostics` で更新件数を返す。
- [x] 2.7 `public.admin_set_reservation_guest_count(p_reservation_id uuid, p_guest_count smallint) returns integer`: `reservations.guest_count.update` ゲート、`guest_count` だけ更新し件数を返す（範囲は既存 CHECK に任せ、違反は 23514 のまま返す）。
- [x] 2.8 全関数: `revoke all on function ... from public; revoke all ... from anon; grant execute ... to authenticated;`（`has_permission` も同様）。
- [x] 2.9 `member_list_view` を `create or replace view ... with (security_invoker = true)` で再定義し、末尾に `role_names text[]`（割り当てロールの `roles.name` を昇順で集約、無ければ `'{}'`）を追加。既存の GRANT を明示再付与する。

## 3. DB: 検証と dev 適用

- [x] 3.1 `supabase/tests/verify_role_permissions_rls.sql` を作る（`verify_operational_settings_rls.sql` の形式: 結果の一時表・`request.jwt.claims` 切替・書き込みは例外で巻き戻し）。dev の非管理者 1 名をスクリプト内で一時的に `staff` に割り当てて検証し、最後に必ず外す。design.md §5「検証 SQL の主な期待値」の全項目を行にする（集計一致・メール NULL / 値あり・直接 SELECT 0 件・チェックイン / 同伴数成功・直接キャンセル 0 件・イベント更新 0 件・割り当て表の読み書き不可・管理者を割り当て不可・一般会員と anon は関数拒否・`get_my_permissions` の 3 パターン）。
- [x] 3.2 `supabase/.temp/project-ref` が dev（`ydkejnlivlzypizrmhwh`）であることを確認して `pnpm db:push`。`verify_role_permissions_rls.sql` と `verify_grants.sql` を `supabase db query --linked --file` で実行し、全行一致と 4 表の GRANT を確認する。
- [x] 3.3 `pnpm static-checks`（check-rls / rollback コメント）が通ることを確認し、1〜3 をコミットする。

## 4. admin: 認証と権限（TDD）

- [x] 4.1 `features/auth` に権限キーの union 型 `Permission` と定数一覧を追加し、Public API から公開する。unit test で 10 キーを固定する。
- [x] 4.2 `auth-client.ts` の `checkIsAdmin` を `fetchMyPermissions()`（`rpc("get_my_permissions")` → `{ isAdmin, permissions }`、未知のキーは捨てる）に置き換える。spec を先に更新（RED）。
- [x] 4.3 `useAuthSession` に `permissions: Ref<ReadonlySet<Permission> | null>` と `can(p)`（管理者は常に true）と `hasAnyAccess` を追加。AAL2 でのみ取得、AAL1 / 未ログインは `null`、取得失敗は `isAdmin=false`・空集合、`signOut` でクリア。`useAuthSession.spec.ts` を先に更新。
- [x] 4.4 着地先の解決関数（`features/auth` に `resolveHomeRoute(session)`: 管理者 → `dashboard`、`events.read` → `events`、どちらも無ければ `null`）を unit test 先行で実装する。
- [x] 4.5 `AuthCallbackPage` / `MfaChallengePage` / `MfaSetupPage` の `dashboard` 直指定を着地先の解決関数に置き換え、利用権限なしはサインアウト → `not-admin`。各 spec を更新する。
- [x] 4.6 `LoginPage` の `not-admin` 文言を「このアカウントには管理画面の利用権限がありません。」に、説明文を運営メンバー向けに改める。spec を更新する。

## 5. admin: ルーター（TDD）

- [x] 5.1 route meta に `permission?: Permission` を型付きで追加し、`events` / `events-detail` に `events.read` を宣言する。ルートに入れるかの判定関数（`canAccessRoute(meta, session)`: public は可、`permission` があれば `can()`、無ければ管理者のみ）を作る。
- [x] 5.2 `registerAuthGuard` を spec（app-routing の 8 段階）どおりに改修: 利用権限なしはサインアウト、入れないルートは着地先へ、`/login`・`/mfa*` 再訪も着地先へ。`router.spec.ts` に副幹事（`/`・`/members`・`/events/new`・`/events/:id/edit`・`/identity-documents`・`/settings` → `/events`、`/events`・`/events/:id` は通過、`/login` → `/events`）と一般会員のケースを先に追加する。

## 6. admin: データ層を権限つき関数へ（TDD）

- [x] 6.1 `entities/event` の `fetchEventsList` を `supabase.rpc("admin_list_events", {}, { count: "exact" })` に置き換え、既存の絞り込み・並び替え・`range` をそのまま適用する。42501 → `PERMISSION_DENIED`。spec を先に更新。
- [x] 6.2 `entities/event-detail` の詳細取得を `rpc("admin_get_event_detail", { p_event_id })` に置き換え（0 件 → `EVENT_NOT_FOUND` は維持、42501 → `PERMISSION_DENIED`）。
- [x] 6.3 `entities/reservation` の参加者取得を `rpc("admin_list_event_participants", { p_event_id })` + `order("created_at")` に置き換え、`ParticipantRow.email` を `string | null` にする。参加者検索（`useEventParticipantsData`）はメールが null の行でメールを照合しない。
- [x] 6.4 `toggleCheckin` を `rpc("admin_set_reservation_checkin", ...)` に置き換え（戻り値 0 → `ALREADY_UPDATED`）、`updateGuestCount` を `rpc("admin_set_reservation_guest_count", ...)` に置き換える。既存のエラー写像（`PERMISSION_DENIED` / `INVALID_GUEST_COUNT` 等）とトーストを維持する。
- [x] 6.5 一覧・詳細・参加者の Error 状態に `PERMISSION_DENIED` の文言「閲覧する権限がありません。」を追加する。

## 7. admin: 画面の出し分け（UI 連続・テストは 9 でまとめて）

- [x] 7.1 ナビ: `navItems` に各項目の `permission?` を持たせ（ルート meta と一致させる。不一致を検出するテストを `app` 層に置く）、`SidebarNavContent` で入れる項目だけ描画。`usePendingCount` は本人確認書類項目を描画する時だけ動く小さな子コンポーネントへ移す。
- [x] 7.2 イベント一覧: `EventsToolbar` / `EventsEmptyState` の「新規作成」、`EventsTable` の「編集」「複製」（デスクトップ・モバイル）を `can('events.write')` で出し分け、操作列が空ならデスクトップの列ごと描画しない。
- [x] 7.3 イベント詳細 TopBar: 「編集」を `events.write`、「告知文をコピー」と `AnnouncementDialog` を `announcements.copy` で出し分ける。
- [x] 7.4 参加者表: メール列（ヘッダ・セル・モバイル行）を `members.contact.read`、氏名ボタンを `members.read`（無ければプレーンテキスト）、キャンセル代行を `reservations.cancel`、チェックイン Switch を `reservations.checkin`（無ければ「済」「未」の読み取り表示）、同伴数の増減を `reservations.guest_count.update`（無ければ数値表示）で出し分ける。
- [x] 7.5 `EventDetailPage`: `MemberDetailSheet` と `?detail=` の同期を `members.read` がある時だけ組み込む。

## 8. admin: 副幹事の任命・解除

- [x] 8.1 `entities/member` にロール割り当ての API（対象会員の割り当てロール取得（実装では `fetchMemberRoleState` として `members.role` も同時取得し、管理者の行でセクションを出さない判定に使う。`member_roles` → `members` の FK が 2 本あるため `member_roles!member_roles_member_id_fkey` を明示） / `staff` の任命 = `member_roles` insert（`assigned_by` は自分）/ 解除 = delete）を TDD で追加する。23505 → `ALREADY_ASSIGNED`、delete 0 件 → `NOT_ASSIGNED`、42501 → `PERMISSION_DENIED`。ロール id / ロールキーは Branded Type。`MemberListRow` に `roleNames: readonly string[]` を追加し、一覧・詳細の select に `role_names` を足す。
- [x] 8.2 `features/member-role-assign` を新設（composable + 確認ダイアログ）。任命・解除・二重操作・失敗の文言とトースト、成功時の `roleChanged` 通知。composable は TDD。
- [x] 8.3 `MemberDetailSheet` の修正依頼セクションと「危険な操作」の間に「運営ロール」セクションを追加（`roles.assign` があり、対象が管理者でない時だけ。Loading / Empty / Error / Success）。`roleChanged` で会員一覧を再取得する。
- [x] 8.4 会員一覧（`MembersListTable` のデスクトップ・モバイル）の氏名横にロール名 Badge を出す。

- [x] 8.5 （ローカル確認時のフィードバック）運営ロールを roles 表から読むチェックボックス一覧（複数ロール可・表示名＋説明・付け外しごとに確認ダイアログ）に作り替える。`supabase/migrations/20261227000000_roles_description.sql` で roles に説明列を追加（staff に説明を seed）し dev に適用。entities は `fetchAssignableRoles` / `fetchMemberRoleState`（role_id 配列）/ `assignMemberRole` / `revokeMemberRole`（role_id 指定）、feature は `useMemberRoles`。検証 SQL に「副幹事の説明あり」を追加。

## 9. docs と最終確認

- [x] 9.1 `docs/06-品質・セキュリティ/03-アクセス制御・認可設計.md` を更新: §2 ロール定義に副幹事と権限キー表、§3 に 4 表の RLS、§4 に `has_permission` / `get_my_permissions` と権限つき関数、§7 に副幹事の任命は会員詳細シートから行う旨、§7.1 の認証ステート表に副幹事を追加。
- [x] 9.2 `pnpm -r test` / `pnpm lint` / `pnpm stylelint` / `pnpm typecheck` / `pnpm depcruise` / `pnpm --filter @high-q/admin build` がすべて通ることを確認する（UI 連続タスク 7・8 の component test 追加・更新もここで完了させる）。
- [ ] 9.3 dev で一般会員 1 名を副幹事に任命し、verify-locally Skill でローカル確認手順（管理者 / 副幹事 / 一般会員の 3 アカウント、design.md D7 の E2E 対象シナリオ ①② を含む）を翔太郎くんに案内して OK を待つ。

---

## 備考・ブロッカー

- 本番適用: マージでフロントが即デプロイされ、本番 migration は `prd-db-push` の承認ゲート待ちになる。管理画面が使えない時間を短くするため、**マージ直後に承認**する。副幹事の本番任命は適用後。
- 関数の中で読むビューが全件で集計されない場合（3.2 の検証で集計不一致）は、関数内に集計を直接書く方式に切り替え、design.md のリスク欄に結果を記録する。
- 実装メモ（Apply 中に判明）: admin アプリにはアプリ内 logger が無いため、design §6 のロギングは「任命・解除の結果はトースト、技術エラーは既存の Sentry 自動捕捉」に読み替えた。監査は `member_roles.assigned_by / created_at` で残す。
- 実装メモ: 3.2 の検証で副幹事の詳細集計＝管理者の集計を確認済み（関数内ビュー方式で問題なし）。

