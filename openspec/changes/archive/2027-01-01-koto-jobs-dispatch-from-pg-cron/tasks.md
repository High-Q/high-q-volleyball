> テストは `pnpm --filter @high-q/court-crawler test`（ルート直の `pnpm exec vitest run` は使わない）。Sentry の見張りへの報告はロジックの新規追加なので 3.1 は TDD で回す。
> dev の Supabase に SQL を流す前は、毎回 `supabase/.temp/project-ref` が dev（`ydkejnlivlzypizrmhwh`）であることを確かめる。

## 1. 準備（翔太郎くん）

- [x] 1.1 ブランチ `fix/422-koto-jobs-dispatch-from-pg-cron` を作る
- [x] 1.2 翔太郎くんが GitHub で fine-grained PAT を作る。Repository access は `High-Q/high-q-volleyball` だけ、Permissions は Actions: Read and write だけ（Metadata: Read は自動で付く）。名前は `koto-pg-cron-dispatch` 程度、期限は選べる最長にして日付を控える（→ 翔太郎くんの判断で無期限。2026-12-31 作成）
- [x] 1.3 翔太郎くんが dev の Supabase Dashboard の Vault 画面（Integrations → Vault → Add new secret）で、名前 `koto_github_dispatch_token` として PAT を登録する。SQL Editor で `vault.create_secret` を打つと履歴に値が残るので使わない。値はレムに渡さない

## 2. Supabase（dev だけに流す SQL）

- [x] 2.1 `supabase/ops/koto-dispatch/01_setup.sql` を作る。何度流しても同じ状態になるように書く
  - 拡張 `pg_cron` と `pg_net` を Supabase の手順どおりに有効にする（`create extension if not exists`）
  - スキーマ `koto_ops` を作る（Data API の公開スキーマに入れない）。`revoke all on schema koto_ops from public, anon, authenticated, service_role`
  - 関数 `koto_ops.dispatch_workflow(p_workflow text, p_inputs jsonb, p_ref text default 'master') returns bigint` を `security definer`・`set search_path = ''` で作る
    - `p_workflow` が `court-crawler-koto.yml` / `court-lottery-koto.yml` 以外なら例外
    - `vault.decrypted_secrets` から `koto_github_dispatch_token` を読む。なければ例外（定時実行の記録に失敗として残す）
    - `net.http_post` で `https://api.github.com/repos/High-Q/high-q-volleyball/actions/workflows/<p_workflow>/dispatches` に `{"ref": p_ref, "inputs": p_inputs}` を送る。ヘッダは LINE 返信窓口の `dispatchApplyJob` と同じ（`Accept` / `Authorization: Bearer` / `X-GitHub-Api-Version: 2022-11-28` / `Content-Type`）。timeout は 10 秒。pg_net の request id を返す
  - `revoke all on function ... from public, anon, authenticated, service_role`。実行できるのは所有者（postgres）だけにする
  - 先頭にこのファイルが dev 専用であること（prd に流さない・migration にしない理由は design 決定 2）と、`-- ROLLBACK:` の手順（`03_unschedule.sql` を流す → 関数とスキーマを drop）をコメントで書く
- [x] 2.2 `supabase/ops/koto-dispatch/02_schedule.sql` を作る。`cron.schedule(<名前>, <cron>, <コマンド>)` を名前つきで登録する（同じ名前なら上書きされるので何度流しても同じ）
  - `koto-court-crawl`: `*/20 21-23,0-14 * * *`（UTC）→ `court-crawler-koto.yml` に `{"scheduled": "true", "reason": "pg_cron 定時実行 (#422)"}`
  - `koto-lottery-notify`: `5 11 27-31 * *` → `court-lottery-koto.yml` に `{"scheduled": "true", "mode": "notify", "reason": "pg_cron 定時実行 (#422)"}`
  - `koto-lottery-remind`: `35 13 28-31 * *` → `court-lottery-koto.yml` に `{"scheduled": "true", "mode": "remind", "reason": "pg_cron 定時実行 (#422)"}`
  - 先頭に「ワークフローの変更（`scheduled` 入力）がマージされてから流す。先に流すと GitHub が 422 で断る」と書く
- [x] 2.3 `supabase/ops/koto-dispatch/03_unschedule.sql`（戻し用）: 3 つの定時実行を、あれば外す（`cron.job` を名前で見て `cron.unschedule`）
- [x] 2.4 `supabase/ops/koto-dispatch/verify.sql`（確認用）: 3 つの定時実行の登録内容（名前・cron・有効か）、直近 24 時間の実行記録（`cron.job_run_details` の時刻・成否・メッセージ）、直近の GitHub の返事（`net._http_response` の時刻・状態コード・エラー・本文の先頭 200 文字）を出す。トークンや送信ヘッダは出さない
- [x] 2.5 dev に `01_setup.sql` を流す（`pnpm exec supabase db query --linked --file supabase/ops/koto-dispatch/01_setup.sql`）。許可していないワークフロー名（例 `ci.yml`）で関数を呼ぶと例外になることを確かめる

## 3. 空き枠チェック（コード・TDD）

- [x] 3.1 `src/notify/cron-monitor.ts` を作る。`startCrawlCheckIn({ enabled }): { finish(status: "ok" | "error"): void }` を export する。`enabled` が `true` なら `Sentry.captureCheckIn({ monitorSlug, status: "in_progress" }, monitorConfig)` を送り、`finish` で同じ `checkInId` に `ok` / `error` を送る。`false` なら何も送らない。見張りの設定は定数にする: slug `court-crawler-koto`、schedule は crontab `*/20 6-23 * * *`・timezone `Asia/Tokyo`、`checkinMargin` 10 分、`maxRuntime` 15 分、`failureIssueThreshold` 3（約 1 時間来なければ Issue）、`recoveryThreshold` 1。テスト（`cron-monitor.spec.ts`・`@sentry/node` を `vi.mock`）: 有効なら始まりと成功を同じ checkInId と設定で送る / 失敗なら `error` を送る / 無効なら何も送らない / `finish` を 2 回呼んでも 2 回目は送らない
- [x] 3.2 `src/run/koto.ts` の `main` で、停止時間帯の判定のあと・ブラウザを起動する前に `startCrawlCheckIn({ enabled: !!process.env.KOTO_SENTRY_DSN && !!process.env.KOTO_CRAWL_SCHEDULED })` を呼ぶ。crawl が最後まで終わり照会できていれば（`summary.ok`）`ok`、照会の失敗や例外で終われば `error` を送ってから `flushSentry` する。LINE の配信確認（`KOTO_TEST_LINE`）と停止時間帯の実行では呼ばない。冒頭のコメントの「GitHub Actions（schedule）から」を「pg_cron の定時実行が起動する GitHub Actions から（#422）」に直す

## 4. ワークフロー

- [x] 4.1 `.github/workflows/court-crawler-koto.yml`: `schedule` を外す。`on:` の上のコメントを「起動は dev の Supabase の pg_cron（JST 6:00〜23:40 の 20 分ごと・`supabase/ops/koto-dispatch/`）からの workflow_dispatch。GitHub の定期実行は間引かれるため使わない（#422）。停止時間帯に始まった手動実行はジョブの中でサイトに触らず終える（#421）」に書き換える。入力 `scheduled`（choice `"false"` / `"true"`、既定 `"false"`、説明「pg_cron の定時実行からの起動（手動では false のまま）」）を足し、env `KOTO_CRAWL_SCHEDULED: ${{ github.event.inputs.scheduled == 'true' && '1' || '' }}` を足す。job summary の Trigger を、定時実行なら `pg_cron 定時実行` と出す
- [x] 4.2 `.github/workflows/court-lottery-koto.yml`: `schedule` を外し、先頭のコメントを「起動は dev の Supabase の pg_cron（27〜31 日の 20:05 は notify、28〜31 日の 22:35 は remind）からの workflow_dispatch。前日・末日の判定はスクリプトが行う（#422）」に書き換える。入力 `scheduled` を 4.1 と同じ形で足す。`KOTO_LOTTERY_MODE` は `github.event.inputs.mode == 'remind'` だけで決める。`KOTO_LOTTERY_FORCE` は `github.event.inputs.scheduled != 'true' && '1' || ''`（定時実行のときだけ日付の判定に従う）。concurrency のコメント（「空き枠 crawl は timeout 15 分で必ず終わるため…」）は今のままで正しいことを確かめる
- [x] 4.3 `src/run/koto-lottery.ts` 冒頭のコメントの起動の説明（「前日と末日の 20:05」「手動実行は KOTO_LOTTERY_FORCE=1」）を、pg_cron からの定時実行と手動実行の違いに合わせて直す

## 5. docs

- [x] 5.1 `docs/03-アーキテクチャ/03-インフラ・CICD構成.md` の court crawler の記述を直す: 起動は dev の pg_cron → workflow_dispatch（3 本の定時実行と時刻）、`supabase/ops/koto-dispatch/` の流し方と順番（`01_setup` → マージ後に `02_schedule`）、Vault の秘密の名前と PAT の権限・期限の日付（翔太郎くんが 1.2 で控えた日付）、Sentry の Cron Monitor `court-crawler-koto`、確認（`verify.sql`）と戻し方（`03_unschedule.sql` + ワークフローの revert）、dev を作り直したら流し直すこと

## 6. 最終確認（マージ前）

- [x] 6.1 `pnpm --filter @high-q/court-crawler test` / `pnpm -r lint` / `pnpm -r typecheck` を通す
- [x] 6.2 （経路は 2026-12-31 4:32 に確認済み: dev の関数 → GitHub 204 → feature ブランチで起動・停止時間帯のため照会せず成功・Trigger は pg_cron 定時実行・ログにトークンなし。6:04 に見張りも確認: Cron Monitor `court-crawler-koto` が無料プランで作られ、報告は ok）feature ブランチを push し、dev で `select koto_ops.dispatch_workflow('court-crawler-koto.yml', '{"scheduled":"true","reason":"#422 疎通確認"}', 'fix/422-koto-jobs-dispatch-from-pg-cron')` を流す（JST 6〜24 時に行う）。`verify.sql` で GitHub の返事が 204、feature ブランチで空き枠チェックが動いて成功すること、Sentry に Cron Monitor `court-crawler-koto` ができて成功の報告が載ることを（Sentry MCP の `find_monitors` で）確かめる。見張りができなければ design の Open Questions に従い翔太郎くんと相談する
- [x] 6.3 （6:06 に確認: FORCE 空で日付の判定に従い、末日・返信待ちのため一覧をログに出した。LINE なし・DB の回は変わらず）同じく `court-lottery-koto.yml` を `{"scheduled":"true","mode":"notify","print_only":"true","reason":"#422 疎通確認"}` で feature ブランチに起動し、日付の判定に従って動くこと（前日・末日ならログに一覧が出る／それ以外の日は何もせず成功）を確かめる。LINE には送らない
- [x] 6.4 Sentry の court-crawler プロジェクトのアラートで、Cron Monitor の Issue がメールで届く設定になっているか（`find_alert_rules`）を確かめる。足りなければ、作る前に翔太郎くんに確認する（→ court-crawler プロジェクトに「Send a notification for high priority issues」= 高優先度の新規・既存 Issue を Issue owners / 有効メンバーにメール、がある。Cron Monitor の失敗 Issue は Sentry の既定で高優先度になるため追加しない。実際にメールが届くかは最初の途絶えで確かめる）
- [x] 6.5 動作確認の結果（6.2〜6.4）と出荷の順番（7 章）を翔太郎くんに伝え、OK をもらってから PR を作る

## 7. 出荷後

- [ ] 7.1 マージ直後に dev へ `02_schedule.sql` を流し、`verify.sql` で 3 本が登録されていることを確かめる。次の :00 / :20 / :40 の空き枠チェックが workflow_dispatch で master から始まり、成功して見張りに `ok` が載ることを確かめる
- [ ] 7.2 出荷が 12/30・12/31 の 20:05 / 12/31 の 22:35 に間に合わない日は、その時刻に候補通知（22:35 は `mode=remind`）を手動で起動して補う
- [ ] 7.3 翌日、前日の空き枠チェックの起動回数を `gh run list --workflow court-crawler-koto.yml --created <日付> --json event` で数え、workflow_dispatch が 50 回以上・JST 0〜6 時の起動が 0 回であることを確かめて Issue #422 に記録する
- [ ] 7.4 翌月の 27〜31 日（2027-01-27〜31）に、候補通知・再通知が予定の時刻に動いたことを確かめる
