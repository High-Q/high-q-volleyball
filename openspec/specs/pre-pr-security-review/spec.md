# pre-pr-security-review Specification

## Purpose
機械チェック（ESLint・migration-safety・CodeQL）では止まらない「この人がこのデータを見てよいか」という意味の穴に備え、該当する PR の作成前に Claude が `/security-review` を回す運用を定める（#429）。運用の詳細の正は `docs/03-アーキテクチャ/05-開発ワークフロー.md`「[4.5] セキュリティレビュー」。

## Requirements
### Requirement: PR 作成前に /security-review の対象かどうかを判定する

Claude は PR を作成する前に、ブランチの差分が `/security-review` の対象かどうかを判定しなければならない（SHALL）。次のいずれかに当てはまる差分は対象としなければならない（SHALL）: DB の migration、Edge Function、認証・権限（ルーターのガード・権限の判定・ロールの割り当て）、データの取得・更新の追加や絞り込み条件の変更、本人確認書類・会員の個人情報を扱う処理、会員の値をログ・Sentry・メール・LINE に渡す処理。判定に迷う場合は対象としなければならない（SHALL）。判定の基準は開発ワークフローのドキュメントを正とし、CLAUDE.md から参照しなければならない（SHALL）。

#### Scenario: migration を含む PR は対象になる

- **WHEN** ブランチの差分に `supabase/migrations/` 配下のファイルが含まれる
- **THEN** Claude はその PR を対象と判定し、PR 作成前に `/security-review` を回す

#### Scenario: 既存ファイルに個人情報の取得を足した PR も対象になる

- **WHEN** 差分が既存の api ファイルに会員のメールアドレスを取得する処理を足している
- **THEN** Claude はパスの一覧に載っていなくても観点から対象と判定し、`/security-review` を回す

#### Scenario: 画面の文言だけの PR は対象外になる

- **WHEN** 差分が LP の文言とスタイルの変更だけである
- **THEN** Claude は対象外と判定し、`/security-review` は回さない

### Requirement: /security-review はテスト緑の後、ローカル確認の案内の前に回す

対象の PR では、Claude は Apply のコミットがすべて終わりテストが緑になった後、翔太郎くんにローカル確認を案内する前に `/security-review` を回さなければならない（SHALL）。ローカル確認での手直しが対象の範囲に及んだ場合は、PR 作成の前にもう一度回さなければならない（SHALL）。

#### Scenario: 指摘の修正を含めてローカル確認を案内する

- **WHEN** Apply の最終確認でテストが緑になり、差分が対象である
- **THEN** Claude は `/security-review` を回し、指摘の修正を済ませてからローカル確認を案内する

#### Scenario: ローカル確認の手直しが RLS に及んだら回し直す

- **WHEN** ローカル確認の後の手直しで migration の RLS ポリシーを変えた
- **THEN** Claude は PR を作成する前に `/security-review` をもう一度回す

### Requirement: 指摘は同じ PR で直すか理由を残し、結果を PR 本文に記録する

Claude は `/security-review` の指摘のうち本物の穴を同じ PR で直さなければならない（SHALL）。誤検知と判断した指摘は、問題にならない理由を PR 本文に書かなければならない（SHALL）。判断に迷う指摘は翔太郎くんに報告して判断を仰がなければならない（SHALL）。PR 本文には「セキュリティレビュー」の節を設け、対象外（とその理由）・指摘なし・指摘の件数と処置のいずれかを必ず書かなければならない（SHALL）。

#### Scenario: 本物の穴は同じ PR で直す

- **WHEN** `/security-review` が、Edge Function がリクエストの会員 ID を信じて他人の予約を操作できると指摘し、Claude が本物と判断した
- **THEN** Claude は同じ PR で JWT の本人と照合するよう直し、PR 本文に指摘と修正を書く

#### Scenario: 誤検知は理由を残す

- **WHEN** 指摘が、RLS で本人の行しか返らないためクエリ側に絞り込みがなくても問題にならないものだった
- **THEN** Claude はコードを直さず、PR 本文にその理由を書く

#### Scenario: 対象外の PR でも判定を記録する

- **WHEN** PR が対象外と判定された
- **THEN** PR 本文の「セキュリティレビュー」の節に、対象外であることと理由が 1 行で書かれている

