## ADDED Requirements

### Requirement: `/auth/link-sent` の再送はログイン専用

`/auth/link-sent` の「メールを再送する」は、`/login` と同じく `signInWithOtp` を `shouldCreateUser: false` で呼ぶ MUST。再送によって `auth.users` 行が作られることがあってはならない（SHALL NOT）。未登録のメールアドレスで再送された場合（URL の `email` クエリの書き換え、待機中の退会など）は、汎用の失敗文言ではなく「このメールアドレスは登録されていません。」を Error 状態で表示する SHALL。この画面に新規会員登録への導線は追加せず、既存の「別のアドレスを使う」（`/login` へ戻る）に委ねる。

#### Scenario: 登録済み会員の再送
- **WHEN** 登録済み会員が `/auth/link-sent?email=<登録済みメール>` で「メールを再送する」を押す
- **THEN** `signInWithOtp` が `shouldCreateUser: false` で呼ばれ、マジックリンクが再送され、「メールを再送しました。」が表示される

#### Scenario: 未登録メールでの再送
- **WHEN** `/auth/link-sent?email=<未登録メール>` で「メールを再送する」を押す
- **THEN** `auth.users` 行は作られず、マジックリンクも送信されず、Error 枠に「このメールアドレスは登録されていません。」が表示される

#### Scenario: 退会済み会員のメールでの再送
- **WHEN** ログインリンクの送信後、待機中に退会（`auth.users` 削除）した会員が「メールを再送する」を押す
- **THEN** `auth.users` 行は作り直されず、マジックリンクは届かず、未登録と同じ文言が表示される
