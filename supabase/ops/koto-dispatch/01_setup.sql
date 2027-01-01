-- =============================================================================
-- koto_ops.dispatch_workflow: 江東区スポーツネットのジョブを GitHub Actions で起動する
-- =============================================================================
-- 背景: Issue #422 GitHub Actions の定期実行（schedule）は混雑で大きく間引かれ、
--       空き枠チェック（20 分ごとの予定）が 1 日 3〜4 回しか動いていなかった。
--       抽選の候補通知も数時間遅れていた。API で頼む起動（workflow_dispatch）は
--       間引かれないので、dev の Supabase の pg_cron からこの関数を呼んで起動する。
--
-- ⚠️ dev の Supabase（ydkejnlivlzypizrmhwh）にだけ流す。prd には流さない。migration にもしない。
--    空き枠チェック・抽選の DB と LINE 返信窓口は dev にあり、migration にすると商用稼働中の
--    prd に使わない拡張と空回りする定時実行が入るため（design 決定 2）。
--    何度流しても同じ状態になる。dev を作り直したら 01_setup → 02_schedule の順に流し直す。
--
-- 流し方: pnpm exec supabase db query --linked --file supabase/ops/koto-dispatch/01_setup.sql
--         （先に supabase/.temp/project-ref が dev であることを確かめる）
-- 前提: GitHub の起動用トークン（fine-grained PAT・この repo の Actions の読み書きだけ）を
--       Vault に koto_github_dispatch_token の名前で登録してあること。登録は Dashboard の
--       Vault 画面から行う（SQL Editor で vault.create_secret を打つと履歴に値が残る）。
-- 参照: openspec/changes/koto-jobs-dispatch-from-pg-cron/design.md
--
-- ROLLBACK:
--   1. supabase/ops/koto-dispatch/03_unschedule.sql を流して定時実行を外す
--   2. drop function if exists koto_ops.dispatch_workflow(text, jsonb, text);
--      drop schema if exists koto_ops;
--   拡張（pg_cron / pg_net）は残しても害はない。
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. 拡張（Supabase の手順どおり）
-- -----------------------------------------------------------------------------

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;


-- -----------------------------------------------------------------------------
-- 2. スキーマ（Data API の公開スキーマ public / graphql_public には入れない）
-- -----------------------------------------------------------------------------

create schema if not exists koto_ops;
revoke all on schema koto_ops from public, anon, authenticated, service_role;


-- -----------------------------------------------------------------------------
-- 3. 起動を頼む関数
-- -----------------------------------------------------------------------------
-- 起動できるのは空き枠チェックと候補通知のワークフローだけ。p_ref はマージ前に
-- feature ブランチで疎通を確かめるため（既定は master）。
-- pg_net は送りっぱなしで、GitHub の返事（成功は 204）は net._http_response に 6 時間残る。
-- トークンは呼ばれるたびに Vault から読む。pg_net の送信待ちの間だけ DB にあり、送ったら消える。

create or replace function koto_ops.dispatch_workflow(
  p_workflow text,
  p_inputs   jsonb,
  p_ref      text default 'master'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text;
begin
  if p_workflow not in ('court-crawler-koto.yml', 'court-lottery-koto.yml') then
    raise exception 'koto_ops.dispatch_workflow: 起動できないワークフローです: %', p_workflow;
  end if;

  select decrypted_secret into v_token
    from vault.decrypted_secrets
   where name = 'koto_github_dispatch_token';
  if v_token is null or v_token = '' then
    raise exception 'koto_ops.dispatch_workflow: Vault に koto_github_dispatch_token がありません';
  end if;

  return net.http_post(
    url := 'https://api.github.com/repos/High-Q/high-q-volleyball/actions/workflows/'
           || p_workflow || '/dispatches',
    body := jsonb_build_object('ref', p_ref, 'inputs', coalesce(p_inputs, '{}'::jsonb)),
    headers := jsonb_build_object(
      'Accept', 'application/vnd.github+json',
      'Authorization', 'Bearer ' || v_token,
      'X-GitHub-Api-Version', '2022-11-28',
      'Content-Type', 'application/json'
    ),
    timeout_milliseconds := 10000
  );
end;
$$;

-- 実行できるのは所有者（postgres・pg_cron が使うロール）だけ。
revoke all on function koto_ops.dispatch_workflow(text, jsonb, text)
  from public, anon, authenticated, service_role;
