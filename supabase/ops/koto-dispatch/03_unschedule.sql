-- =============================================================================
-- 江東区スポーツネットのジョブの定時実行を外す（02_schedule.sql の戻し）
-- =============================================================================
-- 背景: Issue #422。GitHub の定期実行に戻すときは、ワークフローの変更も revert する。
-- 流し方: pnpm exec supabase db query --linked --file supabase/ops/koto-dispatch/03_unschedule.sql
-- =============================================================================

select cron.unschedule(jobname)
  from cron.job
 where jobname in ('koto-court-crawl', 'koto-lottery-notify', 'koto-lottery-remind');
