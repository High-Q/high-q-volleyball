-- =============================================================================
-- 江東区スポーツネットのジョブの定時実行の確認（読むだけ）
-- =============================================================================
-- 背景: Issue #422。Sentry の Cron Monitor（court-crawler-koto）が途絶えを知らせたら、
--       まずこれで定時実行の記録と GitHub の返事を見る。トークンや送信ヘッダは出さない。
-- 流し方: pnpm exec supabase db query --linked --file supabase/ops/koto-dispatch/verify.sql
-- =============================================================================

with jobs as (
  select jobid, jobname, schedule, active
    from cron.job
   where jobname in ('koto-court-crawl', 'koto-lottery-notify', 'koto-lottery-remind')
),
runs as (
  select j.jobname, d.start_time, d.status, d.return_message
    from cron.job_run_details d
    join jobs j using (jobid)
   where d.start_time > now() - interval '24 hours'
   order by d.start_time desc
   limit 20
),
responses as (
  select id, created, status_code, timed_out, error_msg, left(content, 200) as content_head
    from net._http_response
   order by created desc
   limit 20
)
select jsonb_build_object(
  'jobs',      (select coalesce(jsonb_agg(to_jsonb(jobs)), '[]'::jsonb) from jobs),
  'runs',      (select coalesce(jsonb_agg(to_jsonb(runs)), '[]'::jsonb) from runs),
  'responses', (select coalesce(jsonb_agg(to_jsonb(responses)), '[]'::jsonb) from responses)
) as koto_dispatch;
