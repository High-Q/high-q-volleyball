## 1. テスト（再発防止・先に赤を確認）

- [x] 1.1 `apps/reservation/src/pages/LinkSentPage.spec.ts` の再送テストを「`send` が `{ shouldCreateUser: false }` で呼ばれる」に書き換え、テスト名から「login = signup 兼用」を外す（ログイン専用である旨に）
- [x] 1.2 同 spec に「`error` が `unregistered` のとき『このメールアドレスは登録されていません。』が `role="alert"` で表示され、『再送に失敗しました』は出ない」テストを追加する
- [x] 1.3 `pnpm --filter @high-q/reservation test -- LinkSentPage` で 1.1 / 1.2 が失敗することを確認する

## 2. 実装

- [x] 2.1 `apps/reservation/src/pages/LinkSentPage.vue` の `resend()` を `send(email.value, { shouldCreateUser: false })` に変更し、直上のコメントを「ログイン専用画面なので、未登録メールには auth.users を作らない」趣旨に書き換える
- [x] 2.2 同ファイルの `errorMessage` に `case "unregistered": return "このメールアドレスは登録されていません。";` を追加する
- [x] 2.3 同ファイル冒頭（`email` 算出の直後）の「/login が signup と兼用になったため、via は廃止」コメントを、ログイン専用画面である現状に合わせて直す
- [x] 2.4 1.3 のテストが緑になることを確認する
- [x] 2.5 `apps/reservation/src` を `shouldCreateUser: true` / `兼用` で grep し、ログイン経路に兼用前提の設定・コメントが残っていないことを確認する（`features/auth` の共通処理テストの「signup モード」ケースは共通処理の引数検証なので対象外）

## 3. 最終確認

- [x] 3.1 `pnpm -r test` / reservation の型チェック・lint が通ることを確認する
- [x] 3.2 `verify-locally` Skill で動作確認手順を作り、翔太郎くんに案内する（dev の登録済み会員で `/login` → `/auth/link-sent` → 再送でリンクが届く / `email` クエリを未登録アドレスに書き換えて再送すると「登録されていません」が出る / dev の `auth.users` 件数が増えていないこと）
- [x] 3.3 ローカル確認の OK をもらってから PR を作成する（本文に Issue #227 を紐付け）
