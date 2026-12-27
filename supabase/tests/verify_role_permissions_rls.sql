-- =============================================================================
-- ロール・権限（副幹事）の RLS / GRANT / 権限つき関数を検証する（admin-staff-role / #418）
-- =============================================================================
-- 使い方: supabase db query --linked --file supabase/tests/verify_role_permissions_rls.sql
--
-- anon / 一般会員 / 副幹事 / 管理者 を切り替え、取得関数・操作関数・割り当て表・
-- 既存表の直接読み書きを確認する。検証用のイベント・予約・副幹事の割り当ては
-- 最後に外側の例外ですべて巻き戻す（実データは変更しない）。結果は
-- expected / actual の一覧（全行で一致すれば OK）。
-- 前提: members に admin 1 名以上・非 admin 2 名以上、venues に 1 件以上が存在すること。
-- =============================================================================

create temp table if not exists _rpr (seq int, check_name text, expected text, actual text);
truncate _rpr;

do $$
declare
  v_admin   uuid;
  v_staff   uuid;
  v_member  uuid;
  v_venue   uuid;
  v_role    uuid;
  v_event   uuid;
  v_res     uuid;
  v_cnt     int;
  v_bool    boolean;
  v_text    text;
  v_admin_row text;
  v_perms   text[];
  v_out     jsonb := '[]'::jsonb;
begin
  select id into v_admin  from public.members where role = 'admin'  order by created_at limit 1;
  select id into v_staff  from public.members where role <> 'admin' order by created_at limit 1;
  select id into v_member from public.members where role <> 'admin' and id <> v_staff order by created_at limit 1;
  select id into v_venue  from public.venues order by created_at limit 1;
  select id into v_role   from public.roles where key = 'staff';

  begin  -- ===== 外側: 最後に P0002 を投げてすべて巻き戻す =====

    -- ---- fixture（特権ロールで投入） ----
    insert into public.member_roles (member_id, role_id, assigned_by) values (v_staff, v_role, v_admin);

    insert into public.events (name, start_at, end_at, venue_id, visibility, capacity)
    values ('__rpr__ fixture', now() + interval '30 day', now() + interval '30 day 2 hour',
            v_venue, 'published', 20)
    returning id into v_event;

    insert into public.reservations (event_id, member_id, status, guest_count, note)
    values (v_event, v_member, 'reserved', 1, '__rpr__ secret note')
    returning id into v_res;

    -- ---- 初期データ ----
    select count(*) into v_cnt from public.permissions;
    v_out := v_out || jsonb_build_array(jsonb_build_array('seed 権限キー数', '10', v_cnt::text));
    select count(*) into v_cnt from public.role_permissions where role_id = v_role;
    v_out := v_out || jsonb_build_array(jsonb_build_array('seed 副幹事の権限数', '4', v_cnt::text));
    select (description <> '')::text into v_text from public.roles where id = v_role;
    v_out := v_out || jsonb_build_array(jsonb_build_array('seed 副幹事の説明あり', 'true', coalesce(v_text, 'null')));

    -- ---- 管理者 ----
    perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';

    select p.is_admin, cardinality(p.permissions) into v_bool, v_cnt from public.get_my_permissions() p;
    v_out := v_out || jsonb_build_array(jsonb_build_array('admin get_my_permissions', 'true/10', v_bool::text || '/' || v_cnt::text));

    select row_to_json(e)::text into v_admin_row from public.admin_get_event_detail(v_event) e;
    select (email is not null)::text into v_text from public.admin_list_event_participants(v_event) where reservation_id = v_res;
    v_out := v_out || jsonb_build_array(jsonb_build_array('admin 参加者 email あり', 'true', coalesce(v_text, 'null')));

    select array_to_string(role_names, ',') into v_text from public.member_list_view where id = v_staff;
    v_out := v_out || jsonb_build_array(jsonb_build_array('admin member_list_view.role_names', '副幹事', coalesce(v_text, 'null')));

    execute 'reset role';

    -- admin は管理者を割り当て対象にできない
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
      insert into public.member_roles (member_id, role_id, assigned_by) values (v_admin, v_role, v_admin);
      execute 'reset role';
      v_out := v_out || jsonb_build_array(jsonb_build_array('admin が管理者を任命', 'denied', 'allowed'));
    exception when insufficient_privilege then
      v_out := v_out || jsonb_build_array(jsonb_build_array('admin が管理者を任命', 'denied', 'denied'));
    end;

    -- admin は一般会員を任命・解除できる（例外で巻き戻す）
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
      insert into public.member_roles (member_id, role_id, assigned_by) values (v_member, v_role, v_admin);
      get diagnostics v_cnt = row_count;
      v_text := v_cnt::text;
      delete from public.member_roles where member_id = v_member and role_id = v_role;
      get diagnostics v_cnt = row_count;
      raise exception using errcode = 'P0001', message = v_text || '/' || v_cnt::text;
    exception when sqlstate 'P0001' then
      v_out := v_out || jsonb_build_array(jsonb_build_array('admin 任命/解除 行数', '1/1', sqlerrm));
    end;

    -- ---- 副幹事 ----
    perform set_config('request.jwt.claims', json_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';

    select p.is_admin, p.permissions into v_bool, v_perms from public.get_my_permissions() p;
    v_out := v_out || jsonb_build_array(jsonb_build_array('staff get_my_permissions',
      'false/events.read,participants.read,reservations.checkin,reservations.guest_count.update',
      v_bool::text || '/' || array_to_string(v_perms, ',')));

    select public.has_permission('members.contact.read') into v_bool;
    v_out := v_out || jsonb_build_array(jsonb_build_array('staff has_permission(members.contact.read)', 'false', v_bool::text));

    select l.reserved_count::text into v_text from public.admin_list_events() l where l.id = v_event;
    v_out := v_out || jsonb_build_array(jsonb_build_array('staff 一覧 reserved_count（1+同伴1）', '2', coalesce(v_text, 'null')));

    select row_to_json(e)::text into v_text from public.admin_get_event_detail(v_event) e;
    v_out := v_out || jsonb_build_array(jsonb_build_array('staff 詳細 = admin 詳細', 'true', (v_text = v_admin_row)::text));

    select count(*) into v_cnt from public.admin_list_event_participants(v_event);
    v_out := v_out || jsonb_build_array(jsonb_build_array('staff 参加者 行数', '1', v_cnt::text));

    select (email is null)::text || '/' || (display_name <> '退会済み会員')::text
      into v_text from public.admin_list_event_participants(v_event) where reservation_id = v_res;
    v_out := v_out || jsonb_build_array(jsonb_build_array('staff 参加者 email 空 / 氏名あり', 'true/true', coalesce(v_text, 'null')));

    select count(*) into v_cnt from public.members where id = v_member;
    v_out := v_out || jsonb_build_array(jsonb_build_array('staff members 他人の行 SELECT', '0', v_cnt::text));

    select count(*) into v_cnt from public.reservations where id = v_res;
    v_out := v_out || jsonb_build_array(jsonb_build_array('staff reservations 他人の行 SELECT', '0', v_cnt::text));

    select count(*) into v_cnt from public.member_roles;
    v_out := v_out || jsonb_build_array(jsonb_build_array('staff member_roles SELECT', '0', v_cnt::text));

    update public.reservations set status = 'cancelled' where id = v_res;
    get diagnostics v_cnt = row_count;
    v_out := v_out || jsonb_build_array(jsonb_build_array('staff reservations 直接キャンセル 行数', '0', v_cnt::text));

    update public.events set name = '__rpr__ hacked' where id = v_event;
    get diagnostics v_cnt = row_count;
    v_out := v_out || jsonb_build_array(jsonb_build_array('staff events UPDATE 行数', '0', v_cnt::text));

    select public.admin_set_reservation_checkin(v_res, true) into v_cnt;
    v_out := v_out || jsonb_build_array(jsonb_build_array('staff チェックイン（済）', '1', v_cnt::text));
    select public.admin_set_reservation_checkin(v_res, true) into v_cnt;
    v_out := v_out || jsonb_build_array(jsonb_build_array('staff 二重チェックイン', '0', v_cnt::text));
    select public.admin_set_reservation_checkin(v_res, false) into v_cnt;
    v_out := v_out || jsonb_build_array(jsonb_build_array('staff チェックイン（未）', '1', v_cnt::text));

    select public.admin_set_reservation_guest_count(v_res, 2::smallint) into v_cnt;
    v_out := v_out || jsonb_build_array(jsonb_build_array('staff 同伴数変更', '1', v_cnt::text));

    execute 'reset role';

    select status || '/' || guest_count::text || '/' || note into v_text from public.reservations where id = v_res;
    v_out := v_out || jsonb_build_array(jsonb_build_array('staff 操作後の予約（状態/同伴/メモ）', 'reserved/2/__rpr__ secret note', coalesce(v_text, 'null')));

    -- 副幹事は自分にロールを足せない
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', v_staff, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
      insert into public.member_roles (member_id, role_id) values (v_member, v_role);
      execute 'reset role';
      v_out := v_out || jsonb_build_array(jsonb_build_array('staff member_roles INSERT', 'denied', 'allowed'));
    exception when insufficient_privilege then
      v_out := v_out || jsonb_build_array(jsonb_build_array('staff member_roles INSERT', 'denied', 'denied'));
    end;

    -- ---- 一般会員 ----
    perform set_config('request.jwt.claims', json_build_object('sub', v_member, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    select p.is_admin::text || '/' || cardinality(p.permissions)::text into v_text from public.get_my_permissions() p;
    v_out := v_out || jsonb_build_array(jsonb_build_array('member get_my_permissions', 'false/0', v_text));
    execute 'reset role';

    begin
      perform set_config('request.jwt.claims', json_build_object('sub', v_member, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
      perform * from public.admin_list_events();
      execute 'reset role';
      v_out := v_out || jsonb_build_array(jsonb_build_array('member admin_list_events', '42501', 'allowed'));
    exception when insufficient_privilege then
      v_out := v_out || jsonb_build_array(jsonb_build_array('member admin_list_events', '42501', sqlstate));
    end;

    begin
      perform set_config('request.jwt.claims', json_build_object('sub', v_member, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
      perform * from public.admin_get_event_detail(v_event);
      execute 'reset role';
      v_out := v_out || jsonb_build_array(jsonb_build_array('member admin_get_event_detail', '42501', 'allowed'));
    exception when insufficient_privilege then
      v_out := v_out || jsonb_build_array(jsonb_build_array('member admin_get_event_detail', '42501', sqlstate));
    end;

    begin
      perform set_config('request.jwt.claims', json_build_object('sub', v_member, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
      perform * from public.admin_list_event_participants(v_event);
      execute 'reset role';
      v_out := v_out || jsonb_build_array(jsonb_build_array('member admin_list_event_participants', '42501', 'allowed'));
    exception when insufficient_privilege then
      v_out := v_out || jsonb_build_array(jsonb_build_array('member admin_list_event_participants', '42501', sqlstate));
    end;

    begin
      perform set_config('request.jwt.claims', json_build_object('sub', v_member, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
      perform public.admin_set_reservation_checkin(v_res, true);
      execute 'reset role';
      v_out := v_out || jsonb_build_array(jsonb_build_array('member admin_set_reservation_checkin', '42501', 'allowed'));
    exception when insufficient_privilege then
      v_out := v_out || jsonb_build_array(jsonb_build_array('member admin_set_reservation_checkin', '42501', sqlstate));
    end;

    begin
      perform set_config('request.jwt.claims', json_build_object('sub', v_member, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
      perform public.admin_set_reservation_guest_count(v_res, 3::smallint);
      execute 'reset role';
      v_out := v_out || jsonb_build_array(jsonb_build_array('member admin_set_reservation_guest_count', '42501', 'allowed'));
    exception when insufficient_privilege then
      v_out := v_out || jsonb_build_array(jsonb_build_array('member admin_set_reservation_guest_count', '42501', sqlstate));
    end;

    begin
      perform set_config('request.jwt.claims', json_build_object('sub', v_member, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
      insert into public.member_roles (member_id, role_id) values (v_member, v_role);
      execute 'reset role';
      v_out := v_out || jsonb_build_array(jsonb_build_array('member 自分を任命', 'denied', 'allowed'));
    exception when insufficient_privilege then
      v_out := v_out || jsonb_build_array(jsonb_build_array('member 自分を任命', 'denied', 'denied'));
    end;

    -- ---- anon ----
    begin
      execute 'set local role anon';
      perform * from public.admin_list_events();
      execute 'reset role';
      v_out := v_out || jsonb_build_array(jsonb_build_array('anon admin_list_events', 'denied', 'allowed'));
    exception when insufficient_privilege then
      v_out := v_out || jsonb_build_array(jsonb_build_array('anon admin_list_events', 'denied', 'denied'));
    end;

    begin
      execute 'set local role anon';
      perform public.get_my_permissions();
      execute 'reset role';
      v_out := v_out || jsonb_build_array(jsonb_build_array('anon get_my_permissions', 'denied', 'allowed'));
    exception when insufficient_privilege then
      v_out := v_out || jsonb_build_array(jsonb_build_array('anon get_my_permissions', 'denied', 'denied'));
    end;

    begin
      execute 'set local role anon';
      perform 1 from public.member_roles;
      execute 'reset role';
      v_out := v_out || jsonb_build_array(jsonb_build_array('anon member_roles SELECT', 'denied', 'allowed'));
    exception when insufficient_privilege then
      v_out := v_out || jsonb_build_array(jsonb_build_array('anon member_roles SELECT', 'denied', 'denied'));
    end;

    raise exception using errcode = 'P0002', message = 'rollback fixtures';
  exception when sqlstate 'P0002' then
    null;  -- fixture・副幹事の割り当てはここで巻き戻る
  end;

  insert into _rpr (seq, check_name, expected, actual)
  select ord::int, x ->> 0, x ->> 1, x ->> 2
  from jsonb_array_elements(v_out) with ordinality as t(x, ord);
end
$$;

select check_name, expected, actual, (expected = actual) as ok from _rpr order by seq;
