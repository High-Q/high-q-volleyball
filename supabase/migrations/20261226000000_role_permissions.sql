-- =============================================================================
-- role_permissions: 管理者以外の運営ロール（副幹事）と権限ベースの判定（#418）
-- =============================================================================
-- 背景: 副幹事にイベント当日運営（参加者確認・チェックイン・同伴数変更）を任せたい。
--       管理者にすると会員の個人情報まで全開放されるため、権限キー単位で判定する
--       ロール機構を入れる。SaaS 化時の「ロールを作る / 当てる」機能の下地。
--
-- 方針:
--   - 管理者（members.role = 'admin' / is_admin()）は全権限を持つ組み込みロールとして
--     据え置き、既存 RLS には触れない。追加ロールは 4 表で持つ。
--   - 副幹事に members / reservations の RLS は開けない（予約メモ・予約時電話番号・
--     会員の連絡先があるため）。許可した列だけを返す / 更新する SECURITY DEFINER
--     関数を通す。所有者権限ビュー（security_invoker = false）は使わない。
--   - 管理画面は管理者・副幹事とも同じ関数を使う（取得経路を 1 本にする）。
--
-- 参照: openspec/changes/admin-staff-role/design.md D1〜D6
--       openspec/changes/admin-staff-role/specs/role-permissions/spec.md
--       CLAUDE.md Pillar 4 / docs/06-品質・セキュリティ/03-アクセス制御・認可設計.md
-- 検証: supabase db query --linked --file supabase/tests/verify_grants.sql
--       supabase db query --linked --file supabase/tests/verify_role_permissions_rls.sql
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. テーブル作成
-- -----------------------------------------------------------------------------

-- 1.1 権限（権限キーの一覧。管理画面と DB 関数が参照する）
create table if not exists public.permissions (
  key         text        primary key
                          constraint permissions_key_format_check
                          check (key ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'),
  description text        not null,

  created_at  timestamptz not null default now()
);

comment on table public.permissions is
  '権限キーの一覧（#418）。内容は migration で管理し、クライアントからは変更しない。';

-- 1.2 ロール（管理者は含めない。管理者は members.role = admin の組み込みロール）
create table if not exists public.roles (
  id          uuid        primary key default gen_random_uuid(),
  key         text        not null unique
                          constraint roles_key_format_check
                          check (key ~ '^[a-z][a-z_]*$'),
  name        text        not null
                          constraint roles_name_length_check
                          check (char_length(name) between 1 and 32),

  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on table public.roles is
  '管理者以外の運営ロール（#418）。今回は副幹事（staff）のみ。';

drop trigger if exists set_roles_updated_at on public.roles;
create trigger set_roles_updated_at
before update on public.roles
for each row
execute function public.set_updated_at();

-- 1.3 ロールと権限の対応
create table if not exists public.role_permissions (
  role_id        uuid not null references public.roles(id) on delete cascade,
  permission_key text not null references public.permissions(key) on delete cascade,

  created_at     timestamptz not null default now(),

  primary key (role_id, permission_key)
);

comment on table public.role_permissions is
  'ロールが持つ権限キー（#418）。内容は migration で管理する。';

-- 1.4 会員へのロール割り当て
create table if not exists public.member_roles (
  member_id   uuid        not null references public.members(id) on delete cascade,
  role_id     uuid        not null references public.roles(id) on delete restrict,
  assigned_by uuid        references public.members(id) on delete set null,

  created_at  timestamptz not null default now(),

  primary key (member_id, role_id)
);

comment on table public.member_roles is
  '会員に割り当てた運営ロール（#418）。管理者のみ任命・解除。退会（members 削除）で連鎖削除。';

create index if not exists member_roles_role_id_idx on public.member_roles (role_id);


-- -----------------------------------------------------------------------------
-- 2. RLS 有効化
-- -----------------------------------------------------------------------------

alter table public.permissions      enable row level security;
alter table public.roles            enable row level security;
alter table public.role_permissions enable row level security;
alter table public.member_roles     enable row level security;


-- -----------------------------------------------------------------------------
-- 3. RLS ポリシー
-- -----------------------------------------------------------------------------
-- 権限 / ロール / 対応 は管理者の SELECT のみ（書き込みは migration で管理）。
-- 割り当ては管理者のみ SELECT / INSERT / DELETE。UPDATE は作らない。
-- 副幹事・一般会員は割り当て表を読み書きできない（自己昇格の経路を作らない）。
-- 自分の権限は get_my_permissions() でのみ知る。

create policy "permissions_select_admin"
  on public.permissions
  for select
  to authenticated
  using (public.is_admin());

create policy "roles_select_admin"
  on public.roles
  for select
  to authenticated
  using (public.is_admin());

create policy "role_permissions_select_admin"
  on public.role_permissions
  for select
  to authenticated
  using (public.is_admin());

create policy "member_roles_select_admin"
  on public.member_roles
  for select
  to authenticated
  using (public.is_admin());

-- 管理者は全権限を持つため割り当て対象にしない（混乱の元）。自分自身も管理者なので同じ規則で守られる。
create policy "member_roles_insert_admin"
  on public.member_roles
  for insert
  to authenticated
  with check (
    public.is_admin()
    and not exists (
      select 1
      from public.members m
      where m.id = member_roles.member_id
        and m.role = 'admin'
    )
  );

create policy "member_roles_delete_admin"
  on public.member_roles
  for delete
  to authenticated
  using (public.is_admin());


-- -----------------------------------------------------------------------------
-- 4. GRANT（3 ロール明示付与）
-- -----------------------------------------------------------------------------

-- 4.1 anon — 付与しない
revoke all on public.permissions      from anon;
revoke all on public.roles            from anon;
revoke all on public.role_permissions from anon;
revoke all on public.member_roles     from anon;

-- 4.2 authenticated — RLS で管理者に限定
revoke all on public.permissions      from authenticated;
revoke all on public.roles            from authenticated;
revoke all on public.role_permissions from authenticated;
revoke all on public.member_roles     from authenticated;
grant select                 on public.permissions      to authenticated;
grant select                 on public.roles            to authenticated;
grant select                 on public.role_permissions to authenticated;
grant select, insert, delete on public.member_roles     to authenticated;

-- 4.3 service_role（特権・必須）
grant select, insert, update, delete on public.permissions      to service_role;
grant select, insert, update, delete on public.roles            to service_role;
grant select, insert, update, delete on public.role_permissions to service_role;
grant select, insert, update, delete on public.member_roles     to service_role;


-- -----------------------------------------------------------------------------
-- 5. 初期データ
-- -----------------------------------------------------------------------------

insert into public.permissions (key, description) values
  ('events.read',                     'イベント一覧・詳細の閲覧'),
  ('events.write',                    'イベントの作成・編集・複製・削除'),
  ('participants.read',               '参加者・キャンセル待ちの閲覧（氏名・ニックネーム・経験・初回・同伴数・予約日時・状態）'),
  ('members.read',                    '会員一覧・会員詳細の閲覧'),
  ('members.contact.read',            '会員の連絡先（メール）の閲覧'),
  ('reservations.checkin',            'チェックインの切替'),
  ('reservations.guest_count.update', '同伴数の変更'),
  ('reservations.cancel',             'キャンセル代行'),
  ('announcements.copy',              'イベントの告知文コピー'),
  ('roles.assign',                    '運営ロールの任命・解除')
on conflict (key) do nothing;

insert into public.roles (key, name) values
  ('staff', '副幹事')
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_key)
select r.id, p.key
from public.roles r
cross join (values
  ('events.read'),
  ('participants.read'),
  ('reservations.checkin'),
  ('reservations.guest_count.update')
) as p(key)
where r.key = 'staff'
on conflict (role_id, permission_key) do nothing;


-- -----------------------------------------------------------------------------
-- 6. 権限判定関数
-- -----------------------------------------------------------------------------
-- auth.uid() のみを根拠にする（会員 id を引数に取らない）。
-- SECURITY DEFINER で member_roles / role_permissions の RLS を跨いで判定する。

create or replace function public.has_permission(p_permission text)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select public.is_admin()
    or exists (
      select 1
      from public.member_roles mr
      join public.role_permissions rp on rp.role_id = mr.role_id
      where mr.member_id = auth.uid()
        and rp.permission_key = p_permission
    );
$$;

comment on function public.has_permission(text) is
  '呼び出した人が権限キーを持つか（管理者は常に true）。#418';

create or replace function public.get_my_permissions()
returns table (is_admin boolean, permissions text[])
language sql
security definer
set search_path = public
stable
as $$
  select
    public.is_admin(),
    case
      when public.is_admin() then
        coalesce((select array_agg(p.key order by p.key) from public.permissions p), '{}')
      else
        coalesce((
          select array_agg(distinct rp.permission_key order by rp.permission_key)
          from public.member_roles mr
          join public.role_permissions rp on rp.role_id = mr.role_id
          where mr.member_id = auth.uid()
        ), '{}')
    end;
$$;

comment on function public.get_my_permissions() is
  '呼び出した人が管理者か / 持っている権限キー（管理者は全キー）。#418';


-- -----------------------------------------------------------------------------
-- 7. 権限つきの取得関数（イベント一覧・詳細・参加者）
-- -----------------------------------------------------------------------------
-- 既存ビューを関数の中で読み、列定義・集計ロジックを二重に持たない。
-- 関数は所有者権限で動くため、security_invoker のビューも全件で集計される。
-- 権限を満たさない呼び出しは 42501（空で返すと「0 人」と誤読されるため）。
-- 行集合を返すので、PostgREST の絞り込み・並び替え・ページ送り・件数取得が効く。

create or replace function public.admin_list_events()
returns setof public.event_list_view
language plpgsql
security definer
set search_path = public
stable
as $$
begin
  if not public.has_permission('events.read') then
    raise exception 'permission denied: events.read' using errcode = '42501';
  end if;

  return query
    select * from public.event_list_view;
end;
$$;

comment on function public.admin_list_events() is
  '管理画面のイベント一覧（event_list_view と同じ列）。events.read 必須。#418';

create or replace function public.admin_get_event_detail(p_event_id uuid)
returns setof public.event_detail_view
language plpgsql
security definer
set search_path = public
stable
as $$
begin
  if not public.has_permission('events.read') then
    raise exception 'permission denied: events.read' using errcode = '42501';
  end if;

  return query
    select * from public.event_detail_view v where v.id = p_event_id;
end;
$$;

comment on function public.admin_get_event_detail(uuid) is
  '管理画面のイベント詳細（event_detail_view と同じ列）。events.read 必須。#418';

create or replace function public.admin_list_event_participants(p_event_id uuid)
returns setof public.event_participants_view
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_can_read_contact boolean;
begin
  if not public.has_permission('participants.read') then
    raise exception 'permission denied: participants.read' using errcode = '42501';
  end if;

  v_can_read_contact := public.has_permission('members.contact.read');

  -- 列順は event_participants_view と同一。email だけ権限で伏せる。
  return query
    select
      v.reservation_id,
      v.event_id,
      v.member_id,
      v.display_name,
      case when v_can_read_contact then v.email end,
      v.experience_level,
      v.guest_count,
      v.status,
      v.checked_in_at,
      v.created_at,
      v.is_first_time,
      v.nickname
    from public.event_participants_view v
    where v.event_id = p_event_id;
end;
$$;

comment on function public.admin_list_event_participants(uuid) is
  '管理画面の参加者・キャンセル待ち（event_participants_view と同じ列、email は members.contact.read を持つ時のみ）。participants.read 必須。#418';


-- -----------------------------------------------------------------------------
-- 8. 権限つきの操作関数（チェックイン・同伴数）
-- -----------------------------------------------------------------------------
-- 更新する列を絞る。条件付き UPDATE で多重操作を防ぎ、更新件数を返す。

create or replace function public.admin_set_reservation_checkin(
  p_reservation_id uuid,
  p_checked_in     boolean
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if not public.has_permission('reservations.checkin') then
    raise exception 'permission denied: reservations.checkin' using errcode = '42501';
  end if;

  if p_checked_in then
    update public.reservations
       set status = 'attended', checked_in_at = now()
     where id = p_reservation_id
       and status = 'reserved'
       and checked_in_at is null;
  else
    update public.reservations
       set status = 'reserved', checked_in_at = null
     where id = p_reservation_id
       and status = 'attended';
  end if;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

comment on function public.admin_set_reservation_checkin(uuid, boolean) is
  'チェックイン切替（状態とチェックイン時刻のみ）。更新件数を返す。reservations.checkin 必須。#418';

create or replace function public.admin_set_reservation_guest_count(
  p_reservation_id uuid,
  p_guest_count    smallint
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if not public.has_permission('reservations.guest_count.update') then
    raise exception 'permission denied: reservations.guest_count.update' using errcode = '42501';
  end if;

  -- 範囲（0〜5）は reservations_guest_count_range が守る（違反は 23514）。
  update public.reservations
     set guest_count = p_guest_count
   where id = p_reservation_id;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

comment on function public.admin_set_reservation_guest_count(uuid, smallint) is
  '同伴数の変更（guest_count のみ）。更新件数を返す。reservations.guest_count.update 必須。#418';


-- -----------------------------------------------------------------------------
-- 9. 関数の EXECUTE 権限
-- -----------------------------------------------------------------------------
-- authenticated のみ。public / anon からは剥がす。

revoke all on function public.has_permission(text)                                from public, anon;
revoke all on function public.get_my_permissions()                                from public, anon;
revoke all on function public.admin_list_events()                                 from public, anon;
revoke all on function public.admin_get_event_detail(uuid)                        from public, anon;
revoke all on function public.admin_list_event_participants(uuid)                 from public, anon;
revoke all on function public.admin_set_reservation_checkin(uuid, boolean)        from public, anon;
revoke all on function public.admin_set_reservation_guest_count(uuid, smallint)   from public, anon;

grant execute on function public.has_permission(text)                              to authenticated;
grant execute on function public.get_my_permissions()                              to authenticated;
grant execute on function public.admin_list_events()                               to authenticated;
grant execute on function public.admin_get_event_detail(uuid)                      to authenticated;
grant execute on function public.admin_list_event_participants(uuid)               to authenticated;
grant execute on function public.admin_set_reservation_checkin(uuid, boolean)      to authenticated;
grant execute on function public.admin_set_reservation_guest_count(uuid, smallint) to authenticated;


-- -----------------------------------------------------------------------------
-- 10. member_list_view にロール名を追加
-- -----------------------------------------------------------------------------
-- 20260608021105 の定義の末尾に role_names を足す（列順は不変）。
-- security_invoker を維持。roles / member_roles は管理者のみ読めるので、
-- 管理者には実値、それ以外には空配列が返る。

create or replace view public.member_list_view
with (security_invoker = true)
as
select
  m.id,
  m.display_name,
  m.email,
  m.experience_level,
  m.admin_note,
  m.created_at,
  agg.first_attended_at,
  coalesce(agg.attended_count, 0)::int as attended_count,
  agg.last_attended_at,
  jsonb_array_length(coalesce(m.profile -> 'correction_requests', '[]'::jsonb))::int
    as correction_request_count,
  exists (
    select 1
    from public.identity_documents d
    where d.member_id = m.id
  ) as has_identity_document,
  -- #418: 割り当てられた運営ロールの表示名（昇順）。無ければ空配列。
  coalesce((
    select array_agg(r.name order by r.name)
    from public.member_roles mr
    join public.roles r on r.id = mr.role_id
    where mr.member_id = m.id
  ), '{}'::text[]) as role_names
from public.members m
left join lateral (
  select
    min(e.start_at) filter (where r.status = 'attended') as first_attended_at,
    max(e.start_at) filter (where r.status = 'attended') as last_attended_at,
    count(*)         filter (where r.status = 'attended') as attended_count
  from public.reservations r
  join public.events e on e.id = r.event_id
  where r.member_id = m.id
) agg on true;

comment on view public.member_list_view is
  '#150/#296/#293/#418 admin /members 画面用 DTO。members + reservations × events 集計 (attended ベース) + correction_request_count + has_identity_document + role_names (運営ロール名)。';

revoke all on public.member_list_view from anon;
grant select on public.member_list_view to authenticated;


-- =============================================================================
-- ROLLBACK (緊急時のみ手動で実行。フロントを前のコミットに戻してから)
-- =============================================================================
-- ROLLBACK: 20260608021105_add_has_identity_document_to_member_list_view.sql の view 定義を再適用する
--           （role_names 列は drop view + create view が必要: create or replace では列を削れない）
-- ROLLBACK: drop function if exists public.admin_set_reservation_guest_count(uuid, smallint);
-- ROLLBACK: drop function if exists public.admin_set_reservation_checkin(uuid, boolean);
-- ROLLBACK: drop function if exists public.admin_list_event_participants(uuid);
-- ROLLBACK: drop function if exists public.admin_get_event_detail(uuid);
-- ROLLBACK: drop function if exists public.admin_list_events();
-- ROLLBACK: drop function if exists public.get_my_permissions();
-- ROLLBACK: drop function if exists public.has_permission(text);
-- ROLLBACK: drop table if exists public.member_roles;
-- ROLLBACK: drop table if exists public.role_permissions;
-- ROLLBACK: drop table if exists public.roles;
-- ROLLBACK: drop table if exists public.permissions;
-- =============================================================================
