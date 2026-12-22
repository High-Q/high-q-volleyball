-- =============================================================================
-- court_lottery_rounds / court_lottery_candidates: 体育館抽選の月ごとの回と、通知した候補の申込状況
-- =============================================================================
-- 背景: Issue #399 江東区スポーツネットの体育館抽選について、LINE で通知した候補
--       （#398）にオーナーが返信して承認したら、GitHub Actions で抽選に申し込む。
--       通知した番号付きの一覧を保存し、返信の番号はこの一覧で引く（通知から返信まで
--       の間に応募数が変わって順位が入れ替わっても、番号の意味が変わらないようにする）。
--       回（対象月ごとに 1 行）は返信待ち / 承認済み / 申し込まない を持ち、候補は
--       申込の状況（未承認 / 承認済み / 申込中 / 申込済み / 失敗）を持つ。
--       オーナー個人の抽選の状態であり会員（anon / authenticated）には露出しない。
--       LINE 返信の窓口（Edge Function）と GitHub Actions のジョブが service_role で読み書きする。
-- 参照: openspec/changes/koto-lottery-line-approval-apply/specs/data-schema/spec.md
--       CLAUDE.md Pillar 4 / docs/06-品質・セキュリティ/03-アクセス制御・認可設計.md
-- 検証: supabase db query --linked --file supabase/tests/verify_grants.sql
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. テーブル作成
-- -----------------------------------------------------------------------------

create table if not exists public.court_lottery_rounds (
  id                uuid        primary key default gen_random_uuid(),

  target_month      date        not null,   -- 対象月の 1 日（例: 2027-04-01）
  status            text        not null default 'pending'
                                constraint court_lottery_rounds_status_check
                                check (status in ('pending', 'approved', 'declined')),
  reply_deadline_at timestamptz not null,   -- 返信の期限（締切日の 23:30 JST）
  list_sent_at      timestamptz,            -- 最後に一覧を送った時刻
  decided_at        timestamptz,            -- 返信（承認 / 申し込まない）を記録した時刻
  reminded_at       timestamptz,            -- 再通知した時刻

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint court_lottery_rounds_target_month_key unique (target_month)
);

comment on table public.court_lottery_rounds is
  '体育館抽選の月ごとの回（返信待ち / 承認済み / 申し込まない）。オーナー個人向け・会員非公開・service_role のみ読み書き';

create table if not exists public.court_lottery_candidates (
  id            uuid        primary key default gen_random_uuid(),

  round_id      uuid        not null references public.court_lottery_rounds(id) on delete cascade,
  list_no       integer     not null
                            constraint court_lottery_candidates_list_no_check check (list_no >= 1),
  facility_name text        not null,   -- 施設名（例: 深川スポーツセンター）
  room_name     text        not null,   -- 室場名（例: 大体育室。半面は申込時に選ぶ）
  slot_date     date        not null,   -- 利用日
  time_band     text        not null
                            constraint court_lottery_candidates_time_band_check
                            check (time_band in ('morning', 'afternoon', 'night')),
  capacity      integer     not null,   -- 通知したときの枠数
  applicants    integer     not null,   -- 通知したときの応募数
  recommended   boolean     not null default false,
  apply_status  text        not null default 'notified'
                            constraint court_lottery_candidates_apply_status_check
                            check (apply_status in ('notified', 'approved', 'applying', 'applied', 'failed')),
  apply_note    text,                   -- 失敗の理由など
  applied_at    timestamptz,

  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint court_lottery_candidates_round_list_no_key unique (round_id, list_no),
  constraint court_lottery_candidates_round_slot_key
    unique (round_id, facility_name, room_name, slot_date, time_band)
);

comment on table public.court_lottery_candidates is
  '体育館抽選の回ごとに通知した候補（番号付き）と申込状況。オーナー個人向け・会員非公開・service_role のみ読み書き';

-- updated_at トリガー
drop trigger if exists set_court_lottery_rounds_updated_at on public.court_lottery_rounds;
create trigger set_court_lottery_rounds_updated_at
before update on public.court_lottery_rounds
for each row
execute function public.set_updated_at();

drop trigger if exists set_court_lottery_candidates_updated_at on public.court_lottery_candidates;
create trigger set_court_lottery_candidates_updated_at
before update on public.court_lottery_candidates
for each row
execute function public.set_updated_at();


-- -----------------------------------------------------------------------------
-- 2. RLS 有効化
-- -----------------------------------------------------------------------------
-- High Q では RLS なしテーブルを許容しない（CLAUDE.md Pillar 4）。

alter table public.court_lottery_rounds enable row level security;
alter table public.court_lottery_candidates enable row level security;


-- -----------------------------------------------------------------------------
-- 3. RLS ポリシー
-- -----------------------------------------------------------------------------
-- 両テーブルとも、LINE 返信の窓口（Edge Function）と GitHub Actions のジョブ（service_role）
-- だけが読み書きする。anon / authenticated には policy を作らず GRANT も付与しないため、
-- 既定で全拒否（data-schema spec「会員ロールからの露出禁止」シナリオ）。
-- service_role は RLS をバイパスするが、アクセス主体を明示するため policy を定義する。

create policy "court_lottery_rounds_service_all"
  on public.court_lottery_rounds
  for all
  to service_role
  using (true)
  with check (true);

create policy "court_lottery_candidates_service_all"
  on public.court_lottery_candidates
  for all
  to service_role
  using (true)
  with check (true);


-- -----------------------------------------------------------------------------
-- 4. GRANT（3 ロール明示付与）
-- -----------------------------------------------------------------------------
-- Supabase の Data API 仕様変更（2026-10-30 enforce）に備え、
-- `alter default privileges` の自動付与には頼らず 3 ロールを明示的に扱う。

-- 4.1 anon（未認証）— 付与しない。既定付与が残っていても確実に剥奪する。
revoke all on public.court_lottery_rounds from anon;
revoke all on public.court_lottery_candidates from anon;

-- 4.2 authenticated（ログイン会員）— 付与しない。会員には露出しない。
revoke all on public.court_lottery_rounds from authenticated;
revoke all on public.court_lottery_candidates from authenticated;

-- 4.3 service_role（Edge Function / Actions のジョブ用、特権・必須）
grant select, insert, update, delete on public.court_lottery_rounds to service_role;
grant select, insert, update, delete on public.court_lottery_candidates to service_role;


-- =============================================================================
-- ROLLBACK（緊急時のみ手動で実行）
-- =============================================================================
-- ROLLBACK: revoke all on public.court_lottery_candidates from service_role;
-- ROLLBACK: revoke all on public.court_lottery_rounds from service_role;
-- ROLLBACK: drop policy if exists "court_lottery_candidates_service_all" on public.court_lottery_candidates;
-- ROLLBACK: drop policy if exists "court_lottery_rounds_service_all" on public.court_lottery_rounds;
-- ROLLBACK: drop trigger if exists set_court_lottery_candidates_updated_at on public.court_lottery_candidates;
-- ROLLBACK: drop trigger if exists set_court_lottery_rounds_updated_at on public.court_lottery_rounds;
-- ROLLBACK: drop table if exists public.court_lottery_candidates;
-- ROLLBACK: drop table if exists public.court_lottery_rounds;
