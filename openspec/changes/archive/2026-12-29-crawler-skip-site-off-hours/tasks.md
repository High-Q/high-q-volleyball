> テストは `pnpm --filter @high-q/court-crawler test`（ルート直の `pnpm exec vitest run` は使わない）。判定ロジックの新規追加なので、2〜4 の各タスクは TDD で回す。

## 1. 準備

- [x] 1.1 ブランチ `fix/421-crawler-skip-off-hours` を作る

## 2. 停止時間帯の判定（江東区アダプタ・TDD）

- [x] 2.1 `src/adapters/koto-sports/config.ts` に `isKotoSiteOpen(now: Date): boolean` を足す。JST の時（`Intl.DateTimeFormat` の `timeZone: "Asia/Tokyo"`・`hourCycle: "h23"`）が 6 以上なら `true`。停止時間帯の終わりの時（6）は定数にして、サイトが毎晩 0:00〜6:00 に止まることをコメントに書く。`adapters/koto-sports/index.ts` から export する。テスト（`config.spec.ts`）: UTC の Date で JST 23:59（UTC 14:59）/ 0:00（UTC 15:00）/ 5:59（UTC 20:59）/ 6:00（UTC 21:00）/ 3:30（UTC 18:30・12/27 の実例）/ 12:00

## 3. 空き枠チェック

- [x] 3.1 `src/run/koto.ts` の `main` で、LINE の配信確認（`KOTO_TEST_LINE`）の分岐のあと・店とブラウザを作る前に、`isKotoSiteOpen(new Date())` が `false` なら `[court-crawler] サイト停止時間帯（JST 0:00〜6:00）のため照会しない` をログに出し、job summary に同じ旨の 1 行を出して、`flushSentry` してから正常終了する（Sentry には送らない）
- [x] 3.2 `.github/workflows/court-crawler-koto.yml` の schedule のコメントに「定期実行が遅れて停止時間帯に始まった場合は、ジョブの中でサイトに触らず終える（#421）」を足す（cron は変えない）

## 4. 抽選の候補通知と申込（TDD）

- [x] 4.1 `src/run/lottery.ts` の `LotteryDeps` に `isSiteOpen: (now: Date) => boolean` を足す。`runLottery` の notify の流れで、日付による skip の判定のあと・`notifyCandidates` の前に、`isSiteOpen(deps.now)` が `false` なら `{ status: "skipped" }` を返す（`force` でも同じ）。remind の流れは変えない。テスト（`lottery.spec.ts`）: 停止時間帯の notify は driver・store・notify を一度も呼ばずに skipped / 手動（force）でも skipped / 停止時間帯の remind は今まで通り再通知を送る / 既存のテストは `isSiteOpen: () => true` で通ること
- [x] 4.2 `src/lottery/format.ts` に `formatSiteClosedMessage({ target })` を足す。文面: 「{対象月}の抽選: 江東区スポーツネットが止まっている時間（0:00〜6:00）のため、申し込めませんでした。6:00 以降に、もう一度同じ返信を送ると申し込みます（締切は末日 24:00）。」程度。テスト: 対象月が入る / 秘密が入らない
- [x] 4.3 `src/run/lottery-apply.ts` の `LotteryApplyDeps` に `isSiteOpen: (now: Date) => boolean` を、`LotteryApplySummary` に `{ status: "site_closed" }` を足す。`runLotteryApply` で、締切の判定のあと・ログインの前に、`isSiteOpen(deps.now())` が `false` なら `formatSiteClosedMessage` を LINE に送り、`site_closed` を返す（DB を変えない・reporter を呼ばない）。LINE の送信に失敗したら既存の `finish` と同じく `notify` の失敗にする。テスト（`lottery-apply.spec.ts`）: 停止時間帯で対象あり → driver を呼ばず、DB を変えず、reporter を呼ばず、LINE に停止時間帯の文面 / 停止時間帯で対象なし → nothing（LINE なし）/ 停止時間帯で締切後 → 今まで通り締切の失敗 / 停止時間帯で dry-run → 同じく停止時間帯の文面 / 既存のテストは `isSiteOpen: () => true` で通ること
- [x] 4.4 入口 `src/run/koto-lottery.ts` と `src/run/koto-lottery-apply.ts` で `isSiteOpen: isKotoSiteOpen` を渡す。`koto-lottery-apply.ts` の job summary と終了コードで `site_closed` を成功として扱う（`writeJobSummary` に 1 行の表示を足す）。停止時間帯の notify ではブラウザを起動しないよう、`launchContextPage` の前で判定できるなら前に出す（できなければ起動はしてもサイトには触らないことをコードで確かめる）

## 5. 最終確認

- [x] 5.1 `pnpm --filter @high-q/court-crawler test` / `pnpm -r lint` / `pnpm -r typecheck` を通す
- [x] 5.2 動作確認の案内: サイトにアクセスする実行はローカルで夜中に試せないため、単体テストの結果と、停止時間帯の判定を UTC の時刻で確かめた結果を示す。出荷後の確認（次の項目）を翔太郎くんに伝える

## 6. 出荷後

> 6.1 / 6.2 はクラウドの定期エージェント（routine「#421 停止時間帯ガードの本番確認」）が担当し、Issue #421 にコメントで報告する。

- [ ] 6.1 Sentry の COURT-CRAWLER-1 を Resolve する（マージ後 7 日間、停止時間帯の失敗がなければ routine が行う）
- [ ] 6.2 停止時間帯に遅れて始まった定期実行があれば、ログに「照会しない」が出て成功していることを確かめる。翌週の Sentry 週報で court-crawler のエラーが減っていることを確かめる
