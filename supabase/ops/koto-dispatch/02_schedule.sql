-- =============================================================================
-- 江東区スポーツネットのジョブの定時実行（pg_cron・UTC で動く）
-- =============================================================================
-- 背景: Issue #422。01_setup.sql の koto_ops.dispatch_workflow を決まった時刻に呼ぶ。
--
-- ⚠️ dev の Supabase にだけ流す（01_setup.sql の説明を参照）。
-- ⚠️ ワークフローの変更（scheduled 入力）が master にマージされてから流す。先に流すと、
--    GitHub が知らない入力として 422 で起動を断る。
-- 同じ名前の cron.schedule は上書きになるので、何度流しても同じ状態になる。
--
-- 流し方: pnpm exec supabase db query --linked --file supabase/ops/koto-dispatch/02_schedule.sql
-- 確認:   supabase/ops/koto-dispatch/verify.sql
-- ROLLBACK: supabase/ops/koto-dispatch/03_unschedule.sql
-- =============================================================================

-- 空き枠チェック: JST 6:00〜23:40 の 20 分ごと（UTC 21:00〜14:40）。停止時間帯（JST 0〜6 時）には起動しない。
select cron.schedule(
  'koto-court-crawl',
  '*/20 21-23,0-14 * * *',
  $$select koto_ops.dispatch_workflow('court-crawler-koto.yml', '{"scheduled": "true", "reason": "pg_cron 定時実行 (#422)"}'::jsonb)$$
);

-- 抽選の候補通知: 27〜31 日の JST 20:05（UTC 11:05）。前日・末日かはスクリプトが判定する。
select cron.schedule(
  'koto-lottery-notify',
  '5 11 27-31 * *',
  $$select koto_ops.dispatch_workflow('court-lottery-koto.yml', '{"scheduled": "true", "mode": "notify", "reason": "pg_cron 定時実行 (#422)"}'::jsonb)$$
);

-- 抽選の再通知: 28〜31 日の JST 22:35（UTC 13:35）。末日に返信待ちならスクリプトが再通知する。
select cron.schedule(
  'koto-lottery-remind',
  '35 13 28-31 * *',
  $$select koto_ops.dispatch_workflow('court-lottery-koto.yml', '{"scheduled": "true", "mode": "remind", "reason": "pg_cron 定時実行 (#422)"}'::jsonb)$$
);
