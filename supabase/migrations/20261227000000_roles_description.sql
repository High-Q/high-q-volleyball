-- =============================================================================
-- roles.description: 運営ロールの説明（#418）
-- =============================================================================
-- 背景: 会員詳細シートの「運営ロール」を、roles 表から読んだ一覧のチェックボックスで
--       選ぶ UI にした（ロールが増えても画面のコードを変えずに選択肢が増える）。
--       各ロールで何ができるかを一覧に添えて出すため、説明列を足す。
--       RLS / GRANT は 20261226000000_role_permissions.sql のまま（列追加のみ）。
-- 参照: openspec/changes/admin-staff-role/specs/admin-members-list/spec.md
-- =============================================================================

alter table public.roles
  add column if not exists description text not null default ''
    constraint roles_description_length_check
    check (char_length(description) <= 200);

comment on column public.roles.description is
  'ロールで何ができるかの説明（会員詳細シートの運営ロール一覧に表示）。#418';

update public.roles
   set description = 'イベントの閲覧・参加者の確認・チェックイン・同伴数の変更'
 where key = 'staff'
   and description = '';

-- =============================================================================
-- ROLLBACK (緊急時のみ手動で実行。フロントを前のコミットに戻してから)
-- =============================================================================
-- ROLLBACK: alter table public.roles drop column if exists description;
-- =============================================================================
