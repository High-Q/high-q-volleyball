> 進め方: 抽選の申込画面は毎月 20 日〜末日にしか開かないため、**2 の spike を前倒しで 12/31 までに行う**（過ぎたら 1/20 以降）。3〜5 は画面に依存しないので、spike と並べて進められる。7 の申込の画面操作は spike の結果を書いてから作る。
> テストは `pnpm --filter @high-q/court-crawler test` と `pnpm --filter @high-q/edge-functions test`（ルート直の `pnpm exec vitest run` は使わない）。ロジックの新規追加なので、3〜6 の各タスクは TDD で回す。

## 1. 準備

- [x] 1.1 ブランチ `feature/399-koto-lottery-line-approval-apply` を作る

## 2. 申込画面の確認（spike・申込期間中に行う）

- [x] 2.1 一時的な診断モードを作る: 既存の `court-crawler-koto.yml` に一時的な入力 `lottery_apply_diagnose` を足し、feature branch から workflow_dispatch で起動する。診断はログイン → 抽選申込 → 抽選申込状況で、受付中の大体育室のセルを 1 つ選んで「次へ」→ 最大利用区分選択で「半面」→ その先へ進み、**確定・申込・送信にあたるボタンの手前で必ず止まる**（押してよいボタン名を決め打ちにし、それ以外のボタンは押さない）。各画面の見出し・入力項目（ラベル・種類・選択肢・必須かどうか）・ボタン名・リンク名を出す。あわせて、メニューから抽選の申込一覧の画面を開き、表の構造と、取消にあたる操作の有無を出す（取消は押さない）。HTML の全文・セッション ID・氏名・利用者番号・申込番号は出さない（public なリポジトリの Actions ログのため）
- [x] 2.2 診断の結果から、次のことを design.md の「spike 結果」に書く: 半面を選んだ先の画面の流れと入力項目 / 確認画面に出る内容 / 確定ボタンの名前 / 完了画面で成功を見分ける文言（確定は押さないため、ガイドブックや画面の説明から推定し、本番 1 回目で確かめる、と書く） / 抽選の申込一覧の進み方と、枠を見分ける列 / 取消の可否・手順・期限 / 1 回の操作で複数の枠をまとめて申し込めるか
- [x] 2.3 **判断ポイント**: 入力項目に毎回同じ値を入れてよいか（利用人数・利用目的など）を翔太郎くんに確認する。半面を選べない・自動で決められない入力があるなど、design の前提が崩れたら、実装に進まずに報告し、design を直してから続ける
- [x] 2.4 申込一覧と、確認画面までの HTML をテスト用に保存する（`__fixtures__/lottery-apply-conf.html`・`__fixtures__/lottery-applied-list-empty.html`。申込がある行は 7.1 で保存する）。氏名・利用者番号・連絡先・セッション ID・申込番号を消し、`grep` で残っていないことを確かめてからコミットする

## 3. テーブル（Pillar 4）

- [x] 3.1 `supabase/templates/new_table.sql` を出発点に、`supabase/migrations/20261222000000_court_lottery_rounds_candidates.sql` を作る: `court_lottery_rounds` と `court_lottery_candidates`（列・CHECK・UNIQUE・FK は specs/data-schema のとおり）、`updated_at` は既存の `public.set_updated_at()` トリガ、RLS 有効化、`service_role` だけの policy、`anon` / `authenticated` は `revoke all`・`service_role` に CRUD の明示 GRANT、`-- ROLLBACK:` コメント（`20260808000000_court_availability_notifications.sql` と同じ形）
- [x] 3.2 CI の migration チェック（`scripts/static-checks/migrations/check-rls.sh` / `check-my-number.sh` / `check-rollback-comment.sh`）をローカルで通す
- [x] 3.3 dev に適用する（`supabase/.temp/project-ref` が dev = `ydkejnlivlzypizrmhwh` であることを確かめてから `pnpm db:push`）。`supabase db query --linked --file supabase/tests/verify_grants.sql` で、2 テーブルとも `service_role` だけに権限があることを確かめる

## 4. 返信の窓口（Edge Function・TDD）

- [x] 4.1 署名の検証を `supabase/functions/_shared/line-signature.ts` に作る: 受け取った本文そのままを channel secret で HMAC-SHA256 にかけ、base64 にして `X-Line-Signature` と比べる（Web Crypto を使い、Deno と vitest の両方で動く形）。比べるときは長さの違いも含めて、一致までの時間で中身が分からない比べ方にする。テスト（`_tests/line-signature.spec.ts`）: 正しい署名 / 1 文字違う / 署名なし / 本文を 1 バイト変えた / 空のイベント（LINE Developers の「検証」ボタン）
- [x] 4.2 webhook の本文からオーナーのテキストメッセージを取り出す関数を `_shared/line-webhook.ts` に作る: `events[]` のうち `type: "message"`・`message.type: "text"`・`source.type: "user"`・`source.userId` がオーナーのものだけを `{ text, replyToken }` にする。テスト: オーナーのテキスト / 他の人 / スタンプ / 友だち追加 / グループ / 複数イベント / 形の崩れた JSON
- [x] 4.3 返信の解釈を `_shared/lottery-reply.ts` の `parseLotteryReply` に作る: NFKC でならし、前後の空白を除く。`ok`（大小文字問わず）→ おすすめ、`ng` → 申し込まない、`/^\d+([,、\s]+\d+)*$/` → 番号（重複をまとめる・2 件まで）、それ以外 → 不明。テスト: spec「返信の解釈」の各シナリオ（`OK`・`ok`・`ＯＫ`・`1,3`・`1、3`・`１　３`・`NG`・`3,3`・`1,2,3`・`0`・`よろしく`・空文字）
- [x] 4.4 回の状態との判断を `_shared/lottery-reply.ts` の `decideLotteryReply` に作る（DB・通信を持たない関数）: 入力は解釈した返信・回（状態・返信の期限）・候補（番号・おすすめ・申込状況）・現在時刻。出力は「承認を記録して起動」「申し込まないを記録」「申込状況を返事して必要なら起動し直す」「期限後」「受付中の回なし」「番号の誤り」「書き方の案内」のどれかと、返事の文面。テスト: spec「返信と回の状態による判断」の各シナリオ、期限ちょうど（23:30:00 は受付外）、承認済みで全部終わっている（起動し直さない）
- [x] 4.5 返事の文面を `_shared/lottery-reply.ts` に作る: 承認（申し込む枠を「4/3(土) 午後 深川」の形で書き、「結果は数分〜20 分ほどで届きます」と添える）・NG・申込状況・期限後・回なし・番号の誤り・書き方の案内・記録の失敗・起動の失敗（スポーツネットの入口 URL つき）。施設の短い呼び名と日付の書き方は `court-crawler` の `lottery/format.ts` と同じにする（Edge Function からは import できないので、小さな対応表を複製し、コメントで同期先を書く）。テスト: 各文面に秘密が入らないこと、承認の文面に選んだ枠がすべて入ること
- [x] 4.6 本体を `supabase/functions/koto-lottery-line-webhook/index.ts` に作る: POST 以外は 405 → 署名の検証（失敗は 401）→ オーナーのテキストを取り出す（なければ 200）→ 返信の期限内の回を DB から読む（`list_sent_at` があり、`reply_deadline_at` を過ぎていない最新の回。なければ直近の回で期限後の判定）→ `decideLotteryReply` → DB に記録（承認は回を `approved` にし、選んだ候補を `notified` → `approved` に変える）→ 申込ジョブを起動（`POST https://api.github.com/repos/High-Q/high-q-volleyball/actions/workflows/court-lottery-apply-koto.yml/dispatches`、`ref: master`、入力は `dry_run` だけ。返信の文字列は渡さない）→ LINE の reply API で返事 → 200。署名の検証のあとは、失敗しても 200 を返し、`_shared/sentry.ts` に記録する。secrets: `KOTO_LINE_CHANNEL_SECRET` / `KOTO_LINE_CHANNEL_TOKEN` / `KOTO_LINE_OWNER_USER_ID` / `KOTO_GITHUB_DISPATCH_TOKEN` / 任意の `KOTO_LOTTERY_APPLY_DRY_RUN`（`1` で dry-run を起動）
- [x] 4.7 `supabase/config.toml` に `[functions.koto-lottery-line-webhook]` `verify_jwt = false` を足す（LINE は Supabase の JWT を持たないため。署名の検証で守る）

## 5. 候補通知の変更（court-crawler・TDD）

- [x] 5.1 日付の計算を `src/lottery/schedule.ts` に足す: `lotteryRunKind(now)`（JST で明後日が 1 日 → `eve`、明日が 1 日 → `final`、それ以外 → `null`）、`lotteryReplyDeadline(now)`（今月末日の 23:30 JST）、`lotteryApplyDeadline(now)`（今月末日の 24:00 JST）。テスト: 2 月（うるう年を含む）・30 日の月・31 日の月、UTC では日付がずれる時刻（JST 20:05 = UTC 11:05、JST 22:35 = UTC 13:35）
- [x] 5.2 抽選の状態の読み書きを `src/store/lottery-store.ts` に作る（`LotteryStore` のインターフェースと Supabase 実装。service_role）: 回を読む / 回を作るか読み、返信待ちなら候補を入れ替えて `list_sent_at` を更新する / 再通知済みにする / 申込の対象（`approved` と、残っていた `applying`）を読む / `approved` → `applying` の条件つき更新（更新できた件数で押さえられたかを返す）/ 申込済み・失敗・承認済みに戻す。テスト: Supabase の client を偽物にして、条件つき更新の条件と、返信待ち以外では候補を入れ替えないことを確かめる
- [x] 5.3 文面を `src/lottery/format.ts` で変える: 「※ まだ申込はしていません…」を返信の書き方（`OK`／`1,3`（2 件まで）／`NG`、期限 23:30）に置き換える。送り直しの一覧の先頭に「番号はこの一覧のものです」を足す。保存に失敗したときの文面（返信での申込が使えない・入口 URL）、再通知の文面（まだ返信がない・おすすめ 2 件・期限）、申込が終わっていないときの文面、承認済みの回に手動で一覧を送ったときの申込状況の文面を足す。失敗の文面の段階に「DB」を足す。テスト: 既存のテストを直し、新しい文面のテストを足す
- [x] 5.4 実行の流れを `src/run/lottery.ts` で変える: `mode`（`notify` / `remind`）と、店（`LotteryStore`）を外から渡す。notify は `force` でなければ `lotteryRunKind` で前日・末日・何もしないを決め、末日で回が返信待ちでなければサイトにアクセスせずに終わる。手動で承認済みの回なら申込状況だけを送る。読み取りと並べ替えのあと、候補を保存してから送る（保存の失敗は文面を切り替えて送る）。remind は末日だけ動き、回の状態に応じて再通知・申込が終わっていない旨・何もしないを選び、送ったら再通知済みにする（サイトにはアクセスしない）。テスト: 偽物の部品で、前日 / 末日・返信待ち / 末日・承認済み / 末日・申し込まない / 手動・承認済み / 保存の失敗 / remind の 3 通り / 既存の失敗のシナリオがそのまま通ること
- [x] 5.5 入口 `src/run/koto-lottery.ts` を変える: 環境変数 `KOTO_LOTTERY_MODE`（`notify` 既定 / `remind`）、`KOTO_SUPABASE_URL` / `KOTO_SUPABASE_SERVICE_ROLE_KEY` を読み、`KOTO_LOTTERY_PRINT=1` のときは DB にも書かない（店を「読むだけ・書かない」偽物にする）。秘密の伏せ字の一覧に service role key を足す。job summary に動き方（前日・末日・再通知）を出す
- [x] 5.6 `.github/workflows/court-lottery-koto.yml` を変える: schedule を `5 11 27-31 * *`（JST 20:05・前日と末日）と `35 13 28-31 * *`（JST 22:35・再通知）にする。`KOTO_LOTTERY_MODE` は `github.event.schedule == '35 13 28-31 * *'` なら `remind`、手動実行なら入力 `mode`（`notify` / `remind` の選択）から決める。env に `KOTO_SUPABASE_URL` / `KOTO_SUPABASE_SERVICE_ROLE_KEY`（既存の secrets）を足す。concurrency・runner・timeout・permissions は変えない

## 6. 申込ジョブの流れ（court-crawler・TDD）

- [x] 6.1 申込の型と段階を `src/lottery/types.ts` に足す: `LotteryApplyStage`（`login` / `navigate` / `select` / `confirm` / `verify` / `store` / `notify`）と、候補ごとの結果（申込済み・申込一覧にあったので申込済み・失敗と理由・dry-run で確認画面まで・完了を確かめられない）
- [x] 6.2 実行の流れを `src/run/lottery-apply.ts` の `runLotteryApply` に作る（画面の操作・店・LINE・Sentry を外から渡す）: 申込の対象を読む（なければ何もせずに終わる）→ 締切（`lotteryApplyDeadline`）を過ぎていれば全部を失敗にして知らせる → ログイン → 抽選の申込一覧を読む → 候補ごとに: 申込一覧にあれば申込済みにする / なければ `approved` → `applying` で押さえ（押さえられなければ飛ばす。dry-run では押さえずに DB を読むだけにする）→ 目的の日・枠を選ぶ → 半面 → 確認画面の内容を確かめる → dry-run ならここで止める → 確定 → 申込一覧を読み直して、その枠があれば申込済みにする（なければ `applying` のまま残し「申込一覧を確かめてください」）。最後に結果を 1 通にまとめて送る。段階ごとの失敗は段階名つきで Sentry に送り、ジョブを失敗で終わらせる。Sentry に送る理由と、戻り値の集計（job summary 用）には枠の中身（日付・施設・時間帯）を入れず、件数と成否と段階だけにする（design 決定 8）。テスト: spec「承認された候補への申込」「二重申込の防止」「申込結果の通知」「申込の dry-run」の各シナリオ（2 回続けて動かしても確定は 1 回 / `applying` が残っていて申込一覧にある / 押さえられない / 締切後 / 2 件目だけ失敗 / 完了を確かめられない / dry-run で確定が呼ばれず DB が変わらない / LINE 送信の失敗 / Sentry に送った理由と集計に枠の日付・施設名が入らない）
- [x] 6.3 申込の結果の文面を `src/lottery/format.ts` に足す: 候補ごとに「4/3(土) 午後 深川 → 申込済み（申込時 応募5・枠2）」や「→ 失敗: 理由」、dry-run の印、完了を確かめられないときの「申込一覧を確かめてください」、取消の案内（spike の結果しだい）。テスト: 秘密が入らないこと、全候補が入ること

## 7. 申込の画面操作（spike の結果を書いてから）

- [x] 7.1 申込一覧の行の形を確かめる（読み取りは 7.2 の `lottery-apply-parse.ts` の `parseReservationTable` を申込状態の列まで広げた。診断の出力は公開鍵で暗号化して取得した）: 今月（2027 年 4 月分）の抽選にオーナーが手で申し込んだあとに、2.1 の診断で申込一覧の表を出し（申込番号は伏せる）、`__fixtures__/lottery-applied-list.html` に保存する。取消（削除）の操作の名前と、押したときに呼ばれる関数も読んで design の「spike 結果」に書く（押さない）。そのうえで、読み取りを `src/adapters/koto-sports/lottery-applied-parse.ts` に作る（日付・施設・室場・時間帯・申込状態）。テスト: 保存した HTML で件数と値が合うこと、0 件の HTML（`lottery-applied-list-empty.html`）で 0 件になること
- [x] 7.2 申込内容確認の表の読み取り（日付 `MM/DD(曜)`・時間・室場名と半面・種目）を作る。テスト: `lottery-apply-conf.html` で値が合うこと
- [x] 7.3 画面をたどる部分を `src/adapters/koto-sports/lottery-apply-driver.ts` に作る（design「spike 結果」の流れ）: 申込一覧を開く（メニューのリンク「抽選申込内容の確認と削除」。申込の流れに入る前に開く）/ 抽選申込状況で目的の日まで日送りのリンク「次へ」で進み、施設・大体育室・時間帯のセル（`a.number`）を選ぶ / 画像ボタン「次へ」→ 最大利用区分の「半面」の O → 「次へ」→ 最小利用区分の「半面」の O → 「次へ」→ 「内容確認へ」/ 確定（**確定はこの 1 関数だけにする**。画像ボタンで src が `btn-takinou-tyusenmosikomi` のものだけを押し、確認ダイアログの文言が「抽選申込を確定してもよろしいですか？」のときだけ受け入れる。それ以外のダイアログはキャンセルする）。完了画面の文言は記録用にログへ見出しだけ出す（成否は 6.2 の流れが申込一覧で確かめる）。サイトに断られたときは画面のメッセージを理由として返す。politeness（操作の間に 1 秒以上）は既存に合わせる。進み具合のログ（`step:`）には段階名だけを出し、日付・施設・時間帯を出さない
- [x] 7.4 入口 `src/run/koto-lottery-apply.ts` と `package.json` の script `lottery-apply:koto` を作る。環境変数: `KOTO_LOTTERY_APPLY_DRY_RUN=1` で dry-run。秘密の伏せ字・失敗時の軽量診断は `koto-lottery.ts` に合わせる。job summary には件数と成否（承認 N 件・申込済み N 件・失敗 N 件）と失敗した段階だけを出し、枠の中身は出さない。`grep` で、#398 の読み取りの部品（`lottery-driver.ts`）に確定の操作が入っていないことを確かめる
- [x] 7.5 `.github/workflows/court-lottery-apply-koto.yml` を作る: workflow_dispatch だけ（入力 `dry_run`（`false` / `true` の選択）と理由）、concurrency は `court-crawler-koto`（`cancel-in-progress: false`）、`ubuntu-24.04`（#390）、`timeout-minutes: 15`、`permissions: contents: read`、secrets は既存の `KOTO_*`（ID・パスワード・LINE・Supabase・Sentry）。install と Playwright の手順は `court-lottery-koto.yml` と同じにする

## 8. 配備と設定

- [x] 8.1 返信の窓口を dev にデプロイする（`supabase/.temp/project-ref` を確かめてから `pnpm exec supabase functions deploy koto-lottery-line-webhook --project-ref ydkejnlivlzypizrmhwh --no-verify-jwt`）。prd にはデプロイしない
- [x] 8.2 翔太郎くんに設定を案内する（値は Claude に共有しない）: ① GitHub で fine-grained token を作る（対象はこのリポジトリだけ・権限は Actions の Read and write だけ・有効期限を決めてカレンダーに入れる）② Supabase（dev）の Edge Function secrets に `KOTO_LINE_CHANNEL_SECRET` / `KOTO_LINE_CHANNEL_TOKEN` / `KOTO_LINE_OWNER_USER_ID` / `KOTO_GITHUB_DISPATCH_TOKEN` / `KOTO_LOTTERY_APPLY_DRY_RUN=1` を登録 ③ LINE Developers で webhook の URL（`https://ydkejnlivlzypizrmhwh.supabase.co/functions/v1/koto-lottery-line-webhook`）を登録し、「Webhook の利用」をオンにして「検証」が成功することを確かめる ④ LINE Official Account Manager で応答メッセージ（自動応答）をオフにする
- [x] 8.3 返信の窓口を確かめる（マージ前）: テーブルに試しの回と候補を入れ（期限は未来）、オーナーが LINE で「よろしく」「1,2,3」「OK」を送り、返事の文面と DB の変化を確かめる。この時点では申込の workflow が master にないので、起動の失敗の返事になることも確かめる。確かめたら試しの回を消す
- [x] 8.4 `docs/03-アーキテクチャ/03-インフラ・CICD構成.md` の Edge Function の一覧と secrets に、`koto-lottery-line-webhook`（dev だけに置く・JWT 検証なし・LINE の署名で守る）を足す

## 10. すでにある申込の置き換え（2026-12-23 追加・オーナー確定。9.3 の前に行う）

- [x] 10.1 取消の画面の spike（申込期間中・オーナーの申込 2 件があるうちに）: 9.2 で消した診断の足場を一時的に戻し（出力は公開鍵で暗号化する）、申込一覧の画面で**だけ**最初の「取消」ボタンを押して取消の確認画面（`gml_s_c_cancel_conf`）を出す（`OnCancel` は確認画面へ移るだけと関数のソースで確認済み）。確認画面の見出し・表・ボタン（名前・画像・値）と、取消の確定ボタンが呼ぶ関数・確認ダイアログの文言を出す。**取消の確定は押さない**（確定ボタンの名前が「取消」で、一覧のボタンと同じ名前の可能性があるため、一覧の画面かどうかを URL で確かめてから押す）。結果を design の「spike 結果」に書き、確認画面の HTML を、実際の申込を別の値に置き換えて `__fixtures__/lottery-cancel-conf.html` に保存する
- [ ] 10.2 申込一覧の行の扱いを足す（TDD）: 行が対象月の有効な申込か（月/日の月が対象月・申込状態に「取消」を含まない）、行を `4/17(土) 午後 深川` の形の文字にする（施設の短い呼び名は lottery-facilities から）。テスト: 対象月以外・取消済みの行を除くこと、施設名・時間帯の書き方
- [ ] 10.3 申込ジョブの置き換え（TDD）: `LotteryApplyDriver` に `cancel(row)`（取消の確認画面まで進め、dry-run でなければ取消を確定する）を足す。`runLotteryApply` で、申込一覧のうち対象月の有効な申込で承認した枠にないものを、申し込む前に取り消し、取消のあとに申込一覧を読み直して消えたことを確かめる。テスト: spec「すでにある申込の置き換え」の各シナリオ（承認にない申込を取り消してから申し込む / 同じ枠は残す / 全部申込済みなら取り消さない / 取消の失敗でも申込は続ける / 取り消したのに申し込めなかった / dry-run は取消も確定しない / 対象月以外は触らない）
- [ ] 10.4 文面（TDD）: 申込の結果に「取り消した申込」（取消済み・失敗と理由）と「取り消したが申し込めなかった」を足す。LINE 返信の窓口の承認の返事に「いま申し込んである枠のうち、この内容にないものは取り消します」を足す（`supabase/functions/_shared/lottery-reply.ts`）。テスト: 各文面
- [ ] 10.5 通知にいまの申込を載せる（TDD）: `LotteryDriver` に申込一覧の読み取りを足し、`runLottery` の notify で一覧を送るときに読む（読めなくても通知は止めない）。文面に「いまの申込」と「返信するとこの内容に置き換えます」、読めなかったときの一言を足す。テスト: 申込あり / なし / 読み取りの失敗
- [ ] 10.6 取消をたどる部分を `lottery-apply-driver.ts` に足す（10.1 の spike 結果どおり）: 申込一覧の行の「取消」→ 取消の確認画面で、行の内容（日付・時間・室場名）が取り消す申込と同じか確かめる → 取消の確定（**取消の確定はこの 1 関数だけにする**。役割と画像または値で 1 つに定まるときだけ押し、確認ダイアログは文言が一致するときだけ受け入れる）。候補通知の driver（`koto-lottery.ts`）にも申込一覧の読み取りをつなぐ。`grep` で、#398 の読み取りの部品に取消の操作が入っていないことを確かめる
- [ ] 10.7 10.1 の足場を消す（`court-crawler-koto.yml` が master と同じであることを diff で確かめる）。テスト・typecheck・lint が緑

## 9. 確認と PR

- [x] 9.1 `pnpm --filter @high-q/court-crawler test`・`pnpm --filter @high-q/edge-functions test`・typecheck・ルートの lint が緑
- [x] 9.2 2.1 の診断モードを消す。`court-crawler-koto.yml` が元どおりであることを diff で確かめる
- [ ] 9.3 翔太郎くんに確認手順を案内して OK をもらってから PR を作る。Test Plan は 2 段に分ける: マージ前（CI 緑・8.3 の結果・spike の結果）／マージ後（① prd の migration の承認 ② 候補通知を手動実行して、DB に回と候補が入り、LINE に「いまの申込」（オーナーの 2 件）が載ることを確かめる ③ dry-run の設定のまま「OK」を返信し、申込ジョブが取消・申込とも確認画面まで進んで結果が届くことを確かめる ④ `KOTO_LOTTERY_APPLY_DRY_RUN` を外す ⑤ **申込のある状態**: 返信 → 置き換え（承認にない申込の取消）→ 申込 → 結果の通知を通し、スポーツネットの申込一覧で確かめる ⑥ **申込のない状態**: オーナーが手で全部取り消し、レムが dev の DB の回を消してから、候補通知を手動実行して回を作り直し、同じ流れを通す）
