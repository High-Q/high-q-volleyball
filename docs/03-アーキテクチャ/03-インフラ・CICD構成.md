# インフラ・CI/CD 構成

## ホスティング構成

| コンポーネント | サービス | Render サービス名 | 状態 | プラン |
|-------------|---------|------------------|------|--------|
| LP | Render（Static Site） | `high-q-volleyball` | デプロイ済み | 無料枠 |
| Admin | Render（Static Site） | `high-q-admin` | デプロイ済み（#139） | 無料枠 |
| Reservation | Render（Static Site） | `high-q-reservation` | デプロイ済み（#140） | 無料枠 |
| DB / Auth / Storage | Supabase | — | 利用中 | 無料枠 |
| 既存イベントAPI | AWS API Gateway + DynamoDB | — | 既存 | 既存 |

3 アプリ（LP / admin / reservation）すべてが Render Static Site としてデプロイ済み。**未完成アプリを商用公開しないガバナンス方針**（後述）に基づき、admin は #139、reservation は #140 でそれぞれ前提条件（認証ゲート / 主要フロー実装 + 公開判断 OK）を満たしてから `render.yaml` の `services` 配列へ昇格させた。`render.yaml` 末尾の雛形コメントは 3 アプリ完了に伴い消化済。

### 未完成アプリの商用公開禁止ガバナンス

Render Static Site はデフォルトで完全公開され、URL (`<service-name>.onrender.com`) を知っていれば誰でもアクセス可能。認証ゲートのない管理画面や未完成サイトを `services` 配列に追加することは情報漏洩・将来の攻撃面拡大に直結するため、**以下を満たさない限り `services` 配列への追加を禁止する**:

1. **管理画面 (admin)**: Supabase Auth ゲート実装済み + 最低限の管理機能実装済み
2. **公開サイト (reservation 等)**: 最低限の機能実装済み + 公開判断 OK
3. **共通**: env var は `sync: false` で枠だけ定義（CLAUDE.md の `.env を読まない` ルール準拠）
4. **共通**: SPA history routing 利用時は `routes` で `/* → /index.html` リライトを設定
5. **共通**: PR レビューで「公開して問題ない状態か」を明示確認

---

## Render デプロイ設定（render.yaml）

リポジトリルートの `render.yaml` が **真実の源（Blueprint mode）**。Dashboard 側での個別変更は禁止し、すべて本ファイルへの PR 経由で管理する。3 アプリ（LP / admin / reservation）すべてが `services` 配列に定義済で、`render.yaml` 末尾の雛形コメントは消化済。

### LP サービス定義（デプロイ済み）

| 設定項目 | 値 | 役割 |
|---|---|---|
| `name` | `high-q-volleyball` | 既存サービス名。**不変厳守**（#125 二重作成回避） |
| `runtime` | `static` | Static Site として配信（無料枠） |
| `rootDir` | `apps/lp` | 該当ディレクトリ配下の変更のみが LP デプロイをトリガー |
| `branch` | `master` | master 向け変更を deploy 対象とする |
| `buildCommand` | `corepack enable && pnpm install --prod --frozen-lockfile --ignore-scripts && pnpm --filter @high-q/lp build` | pnpm workspace のフィルタで LP のみビルド（#81 でモノレポ対応化） |
| `staticPublishPath` | `dist` | Vite ビルド出力を公開 |
| `autoDeployTrigger` | `checksPass` | GitHub Actions CI 緑のときだけ deploy 起動 |
| `previews.generation` | `automatic` | 全 PR に Preview 環境を自動生成 |
| `envVars[].NODE_VERSION` | `"22"` | ビルド時 Node バージョン統一 |
| `envVars[].VITE_SENTRY_DSN` | `sync:false` + `previewValue` | 本番値は Dashboard 設定 (prd DSN、カットオーバー時に有効化)、PR Preview は dev DSN。空文字なら Sentry 初期化スキップ（#267） |
| `envVars[].VITE_SENTRY_ENVIRONMENT` | `sync:false` + `previewValue` | 本番値は `prd`、PR Preview は `dev` を明示。未設定時は `import.meta.env.PROD` から推定するが、PR Preview も Vite 上は production build のため明示が必須（#267） |

### admin サービス定義（デプロイ済み・#139）

| 設定項目 | 値 | 役割 |
|---|---|---|
| `name` | `high-q-admin` | admin 用 Render サービス名。**不変厳守** |
| `runtime` | `static` | Static Site として配信（無料枠） |
| `rootDir` | `apps/admin` | 該当ディレクトリ配下の変更のみが admin デプロイをトリガー |
| `branch` | `master` | master 向け変更を deploy 対象とする |
| `buildCommand` | `corepack enable && pnpm install --frozen-lockfile --ignore-scripts && pnpm --filter @high-q/admin build` | pnpm workspace のフィルタで admin のみビルド |
| `staticPublishPath` | `dist` | Vite ビルド出力を公開 |
| `routes` | `/* → /index.html` rewrite | vue-router history mode のサブパス直アクセス対応 |
| `autoDeployTrigger` | `checksPass` | GitHub Actions CI 緑のときだけ deploy 起動 |
| `previews.generation` | `automatic` | 全 PR に Preview 環境を自動生成 |
| `envVars[].NODE_VERSION` | `"22"` | ビルド時 Node バージョン統一 |
| `envVars[].SKIP_INSTALL_DEPS` | `"true"` | pnpm workspace のため自動 npm install を skip（#84 で確立） |
| `envVars[].VITE_SUPABASE_URL` | `sync:false` + `previewValue` | 本番値は Dashboard 設定 (prd)、PR Preview は dev URL |
| `envVars[].VITE_SUPABASE_PUBLISHABLE_KEY` | `sync:false` + `previewValue` | 本番値は Dashboard 設定 (prd)、PR Preview は dev 公開キー |
| `envVars[].VITE_SENTRY_DSN` | `sync:false` + `previewValue` | 本番値は Dashboard 設定 (prd DSN、カットオーバー時に有効化)、PR Preview は dev DSN。空文字なら Sentry 初期化スキップ（#267） |
| `envVars[].VITE_SENTRY_ENVIRONMENT` | `sync:false` + `previewValue` | 本番値は `prd`、PR Preview は `dev` を明示。未設定時は `import.meta.env.PROD` から推定するが、PR Preview も Vite 上は production build のため明示が必須（#267） |

### reservation サービス定義（デプロイ済み・#140）

| 設定項目 | 値 | 役割 |
|---|---|---|
| `name` | `high-q-reservation` | reservation 用 Render サービス名。**不変厳守** |
| `runtime` | `static` | Static Site として配信（無料枠） |
| `rootDir` | `apps/reservation` | 該当ディレクトリ配下の変更のみが reservation デプロイをトリガー |
| `branch` | `master` | master 向け変更を deploy 対象とする |
| `buildCommand` | `corepack enable && pnpm install --frozen-lockfile --ignore-scripts && pnpm --filter @high-q/reservation build` | pnpm workspace のフィルタで reservation のみビルド |
| `staticPublishPath` | `dist` | Vite ビルド出力を公開 |
| `routes` | `/* → /index.html` rewrite | vue-router history mode のサブパス直アクセス対応 |
| `autoDeployTrigger` | `checksPass` | GitHub Actions CI 緑のときだけ deploy 起動 |
| `previews.generation` | `automatic` | 全 PR に Preview 環境を自動生成 |
| `envVars[].NODE_VERSION` | `"22"` | ビルド時 Node バージョン統一 |
| `envVars[].SKIP_INSTALL_DEPS` | `"true"` | pnpm workspace のため自動 npm install を skip（#84 で確立） |
| `envVars[].VITE_SUPABASE_URL` | `sync:false` + `previewValue` | 本番値は Dashboard 設定 (prd)、PR Preview は dev URL（admin と同一の dev プロジェクトを共有） |
| `envVars[].VITE_SUPABASE_PUBLISHABLE_KEY` | `sync:false` + `previewValue` | 本番値は Dashboard 設定 (prd)、PR Preview は dev 公開キー（admin と同値） |
| `envVars[].VITE_SENTRY_DSN` | `sync:false` + `previewValue` | 本番値は Dashboard 設定 (prd DSN、カットオーバー時に有効化)、PR Preview は dev DSN。空文字なら Sentry 初期化スキップ（#267） |
| `envVars[].VITE_SENTRY_ENVIRONMENT` | `sync:false` + `previewValue` | 本番値は `prd`、PR Preview は `dev` を明示。未設定時は `import.meta.env.PROD` から推定するが、PR Preview も Vite 上は production build のため明示が必須（#267） |

### Render 運用上の注意

- **`name` 不変厳守**: Blueprint mode は `name` で既存サービスを識別する。変更すると新規サービスが二重作成される（#125 で経験済）
- `branch: master` → master 向けの commit が `autoDeployTrigger` に従って評価される
- `autoDeployTrigger: checksPass` → **GitHub Actions CI がすべて緑になった時のみ deploy が起動**（CI が落ちている間は deploy 抑止）。`commit` トリガー（コミット即デプロイ）は #128 で暫定採用していたが、#80 の CI 構築完了で `checksPass` に切り戻し済み
- `previews.generation: automatic` → PR ごとに LP の Preview URL が自動生成される
- `rootDir` による変更検知 → `apps/lp` 配下が変更されたときだけ deploy される
- buildCommand の `--ignore-scripts` → `prepare`/`postinstall` 等の lifecycle script を無効化（jsdom v25 の `convert-idl` 等が走らないことを保証）
- buildCommand の `--prod` → root devDependencies は install しない（本番不要）。CI 側はフル install してテスト実行する想定
- buildCommand の `pnpm --filter @high-q/lp build` → モノレポ workspace 依存（`@high-q/shared` 等）も含めて LP のみビルド。将来 admin / reservation 追加時もこの形式を踏襲
- ビルドが3回連続失敗した場合は CLAUDE.md Pillar 5 の「デプロイ 3 回連続失敗時の対応」に従う

### 新規 Static Site アプリを追加する際の手順

3 アプリ（LP / admin / reservation）はすべて `services` 配列へ昇格済（admin: #139、reservation: #140）。今後さらに新規 Static Site を追加する場合は、既存 3 サービスのいずれか（特に admin / reservation）の定義を参照テンプレートとして利用し、以下を必ず確認する:

1. **追加対象アプリの状態確認**: 認証ゲート実装済み（管理画面系）、または公開判断 OK（公開サイト系）。「未完成アプリの商用公開禁止ガバナンス」を再読
2. **PR 作成前**: Render Dashboard で既存 3 サービスの env var 一覧をスクリーンショット or テキスト退避
3. **PR 内容**:
   - `services` 配列に新サービスブロックを追加（既存サービスを参考）
   - SPA history routing 利用時は `routes` で `/* → /index.html` リライト設定
   - Supabase 系 env var は `sync: false`（本番値）+ `previewValue`（dev 値）の 2 段構造で定義（CLAUDE.md の `.env を読まない` ルール準拠、#184 で確立）
4. **PR Preview の制約**: 新サービスを services 配列に**初めて追加する PR** は構造的に Preview が出ない（Render Blueprint Instance がマージ後の Re-sync まで認識しない）。CI 緑 + コードレビューで進め、本番動作確認はマージ後 Dashboard 操作後に実施
5. **マージ後の Dashboard 操作**:
   - Blueprint Instance Re-sync で新規サービスが作成されることを確認
   - 新規サービスの Supabase 系 env var 値（prd）を Dashboard で設定
   - 既存サービスの env var 値が保持されていることを確認
   - Supabase Auth → Redirect URLs に新サービス本番ドメインを追加
   - 本番 URL が 200 を返すことを確認

---

## CI/CD パイプライン（GitHub Actions）

### ワークフロー構成

`.github/workflows/ci.yml` で `install` ジョブ完了後に **typecheck / lint / test / build / e2e / static-checks / migration-safety の 7 ジョブを並列実行**する。

```
[install] (pnpm store キャッシュ + frozen-lockfile install)
   ↓ needs
   ├── [typecheck]         pnpm -r typecheck
   ├── [lint]              全アプリの ESLint + admin / reservation の stylelint
   ├── [test]              pnpm -r test:coverage（coverage threshold あり）
   ├── [build]             pnpm -r build
   ├── [e2e]               Playwright (PR=smoke / master=full、ブラウザ cache あり、失敗時 artifact upload)
   ├── [static-checks]     service_role grep・dependency-cruiser（FSD の依存方向）・4 状態テスト / E2E 件数（warning）
   └── [migration-safety]  migration の RLS 網羅・マイナンバー SOP・ロールバック手順コメント（migration の変更がなければ検査を飛ばして緑）
```

各 job は独立 runner で動き、1 つが失敗しても他はキャンセルされず最後まで走る（PR で問題を一度に把握できる）。Wall time の実測値は ~75 秒（install 13-17s + 並列 max ≈ e2e 40-60s、cache hit 後）。

ci.yml とは別に、次の 2 つが PR で動く。

| チェック | 動かしているもの | 対象 |
|---|---|---|
| `CodeQL` | GitHub の code scanning（default setup。ワークフローファイルはない） | Actions と JavaScript / TypeScript。PR・master への push・週 1 回 |
| `dry-run (PR diff against prd)` | `.github/workflows/db-push-prd.yml` | `supabase/migrations/**` を触る PR のみ（後述の「prd 自動 db push ワークフロー」） |

### トリガー

| イベント | 対象 |
|---|---|
| `pull_request` (`opened` / `synchronize` / `reopened` / `ready_for_review`) | `master` 向け PR のみ |
| `push` | `master` ブランチのみ（マージ後の sanity check） |

`ready_for_review` を types に含めることで draft PR では CI が起動しない。

### concurrency

```yaml
concurrency:
  group: ci-${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}
```

- 同一 PR への連続 push で古い run を自動キャンセル
- master push は履歴に checks を残すためキャンセルしない

### キャッシュ戦略

- **pnpm store** キャッシュ（key: `pnpm-store-${{ runner.os }}-${{ hashFiles('**/pnpm-lock.yaml') }}` + restore-keys 部分一致 fallback）
- **Playwright ブラウザバイナリ** キャッシュ（key: `playwright-${{ runner.os }}-${{ hashFiles('**/pnpm-lock.yaml') }}`、e2e job のみ、~250MB）
- Vite / Vitest / `tsbuildinfo` / ESLint キャッシュは投資対効果が薄いため不採用

### Node / pnpm

- Node: `22` 固定（GitHub-hosted runner の最新 22.x に追随）
- pnpm: `corepack enable` で root `package.json` の `packageManager` 指定版を使用（Render と同方式）

### 必須 CI チェック（PR 必須条件）

PR は次の 9 件すべてがパスするまでマージ不可とする（GitHub ブランチ保護で設定、後述）。`e2e` は PR では smoke のみ（`@smoke` タグ）、master push ではフル E2E を実行する。

- ci.yml の 8 ジョブ: `install` / `typecheck` / `lint` / `test` / `build` / `e2e` / `static-checks` / `migration-safety`
- `CodeQL`（code scanning）

`dry-run` は必須にしない。migration を触る PR でしか起動しないため、必須にすると migration を触らない PR ではチェックが永遠に来ず、マージできなくなる。`migration-safety` は毎回起動し、migration の変更がなければ検査を飛ばして緑になるので、必須にできる。

---

## GitHub ブランチ保護設定

> **人間側で行う設定**: GitHub リポジトリ → Settings → Branches → Add rule

### `master` ブランチへの必須設定

| 設定項目 | 値 | 理由 |
|---------|-----|------|
| Require a pull request before merging | ✅ ON | 直接 push を防ぐ |
| Require approvals | 0（個人開発のため） | - |
| Dismiss stale pull request approvals | ✅ ON | 再レビュー担保 |
| Require status checks to pass | ✅ ON | CI 必須 |
| Required status checks | `install`, `typecheck`, `lint`, `test`, `build`, `e2e`, `static-checks`, `migration-safety`, `CodeQL` | 9 件すべて必須（`dry-run` を外す理由は上の「必須 CI チェック」） |
| Require branches to be up to date | ✅ ON | マージ前に最新化 |
| Do not allow bypassing the above settings | ✅ ON | 管理者も例外なし |
| Allow force pushes | ❌ OFF | 履歴破壊を防ぐ |
| Allow deletions | ❌ OFF | master 削除を防ぐ |

### 設定手順

1. GitHub リポジトリページ → **Settings** タブ
2. 左サイドバー → **Branches**
3. **Add classic branch protection rule** をクリック
4. Branch name pattern: `master`
5. 上記の項目をすべて設定して **Create** をクリック

ルールセット（Settings → Rules）は使っていない。classic の branch protection rule だけで運用している。

### 設定の確認

上の表は 2027-01-01 に API で確かめた実際の設定。設定を変えたときは、同じ PR でこの節も直す。

```bash
gh api repos/High-Q/high-q-volleyball/branches/master/protection \
  --jq '{checks: .required_status_checks.contexts, strict: .required_status_checks.strict, enforce_admins: .enforce_admins.enabled}'
```

---

## CodeQL（code scanning）

GitHub の default setup で動かしている（ワークフローファイルはない。設定は Settings → Code security → Code scanning）。対象は Actions と JavaScript / TypeScript で、PR・master への push・週 1 回スキャンする。

- PR で **high 以上の新しいアラート**が出ると、必須チェックの `CodeQL` が赤になり、マージできない
- 本物なら、同じ PR で直す（例: #425 の書式文字列の修正）
- 誤検知なら、PR 画面のアラート（または Security → Code scanning）から理由を選び、コメントを付けて dismiss する。理由はコードを読んだ人が納得できる具体さで書く

CodeQL は知られた脆弱性の**パターン**を見る。「この人がこのデータを見てよいか」という**意味**の穴（RLS の条件ミス・なりすまし・権限確認漏れなど）は見られないので、該当する PR は作成前に Claude が `/security-review` を回す（`docs/03-アーキテクチャ/05-開発ワークフロー.md`「[4.5] セキュリティレビュー」）。

---

## セキュリティ設定（有効化済み）

Settings → Code security で設定している。2027-01-01 時点の状態:

| 設定 | 状態 | 役割 |
|---|---|---|
| Dependabot alerts / security updates | ✅ 有効 | 依存の脆弱性を知らせ、修正 PR を自動で作る |
| Secret scanning | ✅ 有効 | コミットされた秘密情報（既知の発行元のキー）を検出してアラートを出す |
| Push protection | ✅ 有効 | 秘密情報を含む push をその場でブロックする |
| Secret scanning の独自パターン（provider 以外） | ❌ 無効 | - |
| Secret scanning の有効性チェック | ❌ 無効 | - |
| Code scanning（CodeQL） | ✅ 有効 | 上の「CodeQL」参照 |

確認コマンド:

```bash
gh api repos/High-Q/high-q-volleyball --jq .security_and_analysis
gh api repos/High-Q/high-q-volleyball/code-scanning/default-setup
```

Dependabot のバージョン更新の設定ファイルは `.github/dependabot.yml`（npm・週 1 回）。

### シークレットのアラートが出たとき

このリポジトリは公開されている。秘密情報がコミットされた時点で、第三者に読まれた前提で動く。**履歴から消す（force push など）だけでは足りない。**

1. **発行元で失効させ、再発行する**（Supabase の API キー・GitHub の PAT・LINE の Channel secret / アクセストークン・Gmail のアプリパスワードなど）
2. **保管先を新しい値に更新する**: Render Dashboard の環境変数・Supabase の Edge Function Secrets・GitHub の Actions Secrets。値は Claude に共有しない（CLAUDE.md セキュリティルール）
3. 古い値で動いていた処理（Edge Function・定期ジョブなど）が新しい値で動くことを確かめる
4. Security → Secret scanning のアラートを「Revoked」で閉じる

### push がブロックされたとき（push protection）

- **本物の秘密情報**: push を通さない。コミットから取り除き（`git commit --amend` や rebase で該当のコミットを直す）、push し直す。まだ公開されていないので失効は必須ではないが、ローカル以外（ログ・チャットなど）に出ていたら失効させる
- **誤検知・テスト用のダミー値**: ブロック画面のリンクから理由（false positive / used in tests）を選んで通す

### Dependabot アラートの扱い（#417 で確立）

孫依存（`package.json` に直接書いていない依存）の脆弱性は、次の順で対処する。正式な決まりは `openspec/specs/monorepo-workspace/spec.md`。

1. **親パッケージを同じメジャー内で更新する**: 更新で脆弱版が解決木から消えるなら、これを優先する
2. **同じメジャー内でオーバーライドする**: ルート `package.json` の `pnpm.overrides` で修正版へ寄せる。下限は最新 advisory の修正版以上にし、メジャーは跨がない
3. **経路を評価して dismiss する**: 1・2 のどちらでも直せない場合に限る。`pnpm why -r` で残る全経路を洗い出し、経路ごとに次の順で確かめる
   1. **脆弱なコードが実際に動くか**: パッケージが依存木にあっても、親が脆弱な関数を呼ばない・そもそも読み込まないことがある。親のソースを読み、可能なら実行して確かめる（例: 関数呼び出しを数える require フックを付けて実際のコマンドを流す）。動かないなら `not_used` で dismiss する
   2. **動く場合、第三者の入力が届くか**: 外部サイトの HTML・利用者の入力などが届く経路がなければ `tolerable_risk` で dismiss し、解消の手段（親の更新など）があれば Issue を起こす。届く経路が 1 つでも残るなら dismiss せず、メジャー更新か置き換えを別 Issue で扱う

- 対処の前に `pnpm audit` で、Dependabot にまだ出ていない最新の advisory とも照らし合わせる（Dependabot のアラートは数日〜数週間遅れることがある）
- 親の更新で依存木から消えたパッケージのオーバーライドは削除する
- dismiss するときは、アラートのコメントに「残っている経路・判断理由・見直しのきっかけ」を書き、下の受容中リスク一覧にも同じ内容を載せる
- 「開発ツールだから」「本番で動かないから」だけを理由にしない。ローカルと CI も攻撃の対象になる。このリポジトリは公開されていて、誰でも fork から PR を出せる（初回の投稿者の CI は承認制・fork PR の CI には Secrets が渡らない）

#### 受容中リスク一覧

2026-12-28 時点。「動くか」は実測の結果。

| パッケージ | 残っている経路 | 脆弱なコードは動くか | 判断（dismiss 理由） | 見直しのきっかけ |
|---|---|---|---|---|
| domutils 3 系 | stylelint → postcss-html 1 系 → htmlparser2 8 系 | **動かない**。postcss-html は htmlparser2 の `Parser` / `Tokenizer` だけを使い、domutils は htmlparser2 の `parseFeed` と `DomUtils` 再エクスポートでしか使われない。全 `.vue`（147 件）に stylelint を流して、domutils の関数呼び出しが 0 回であることを実測 | `not_used` | postcss-html が htmlparser2 11 系以上（domutils 4 系）に対応したとき。postcss-html は CommonJS、htmlparser2 11 系以上は ESM 専用のため、メジャー跨ぎのオーバーライドで差し替えない |
| glob 13 系 | @vue/test-utils → js-beautify 2 系 → glob 13 系 | **動かない**。glob を読み込むのは js-beautify のコマンドライン版（`cli.js`）だけで、test-utils が使う API（`require('js-beautify')`）では読み込まれないことを実測 | `not_used` | js-beautify が glob 14 系に対応したとき |
| minimatch 10 系 | @vue/test-utils → js-beautify 2 系 → editorconfig 3 系 / glob 13 系 | **動かない**。editorconfig と glob はどちらも js-beautify のコマンドライン版だけが読み込む（実測） | `tolerable_risk`（下の vue-tsc 経由と同じアラートのため） | js-beautify が editorconfig 4 系・glob 14 系に対応したとき |
| minimatch 9 系 | vue-tsc 2 系 → @vue/language-core 2 系 | **動く**。`tsconfig` の `vueCompilerOptions` にある属性名のパターン（`dataAttributes` / `htmlAttributes`）と、テンプレートの属性名を照合する。パターンは自分たちの設定（既定値 `aria-*` を含む）で、第三者の入力は届かない | `tolerable_risk` | vue-tsc を 3 系へ上げたとき（3 系は minimatch を使わない）。Issue で対応する |
| parse5 7 系（Dependabot 未発行） | jsdom 25 系（テスト環境） | **動く**。テストで組み立てた HTML を jsdom が解析する。入力は自分たちのコンポーネントとテストコードのみ | アラートが出たら `tolerable_risk` | jsdom を 27 系以上へ上げたとき（27 系以上は parse5 8 系） |

---

## ローカル開発環境

```bash
# 開発サーバー起動
pnpm dev:lp          # LP のみ: http://localhost:5175

# ビルド
pnpm build:lp        # LP ビルド
pnpm build           # 全アプリビルド

# Lint
pnpm lint            # 全アプリ lint

# Node.js バージョン確認
node -v              # v22.x.x であること
```

---

## 環境変数管理

### Supabase 接続情報の dev / prd 切替（#184 で確立）

| 変数 | 値の出どころ | 用途 |
|------|------|------|
| `VITE_SUPABASE_URL` | dev/prd でそれぞれ別プロジェクト URL | Supabase プロジェクト URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | dev/prd でそれぞれ別 Publishable Key (公開キー) | Supabase クライアント認証用キー |
| `NODE_VERSION` | render.yaml | ビルド時の Node バージョン指定 |

#### 値の配置先

| 環境 | 配置 | 値 |
|---|---|---|
| 本番デプロイ (master) | `render.yaml` の `envVars: sync: false` + Render Dashboard で実値設定 | **prd** プロジェクトの URL/Key |
| PR Preview | `render.yaml` の `envVars: previewValue:` で git コミット | **dev** プロジェクトの URL/Key (公開キーなのでコミット可) |
| ローカル開発 | リポジトリ root の `.env.local` (gitignore 対象) | **dev** プロジェクトの URL/Key |

アプリ側 `shared/api/supabase.ts` は `import.meta.env.VITE_SUPABASE_*` を読むだけで dev/prd を判別しない。環境変数の値で透過的に切替わる。

#### セキュリティ運用ルール

- `.env.local` は `.gitignore` に含まれており、コミット禁止
- `VITE_` プレフィックスの変数はバンドルに含まれる（公開して問題ないもののみ設定）
- Publishable Key は **公開キー** (RLS で保護) なので `previewValue` に書いて git にコミットしてよい
- **Secret Key** (`sbs_xxx`、旧 `service_role` 相当) は `previewValue` を含むあらゆる場所に書いてはならない (RLS バイパス)
- prd の URL/Key は翔太郎くん本人のみが Supabase Dashboard で所有し、Claude には共有しない

### Migration の dev / prd 同期運用ルール（#184 で確立、#268 で prd 側を自動化）

新規 migration を `supabase/migrations/<timestamp>_<name>.sql` として追加した際の運用:

- **dev**: 引き続き手動 push（テスト用途で自由に汚していい前提）
- **prd**: master マージ時に GitHub Actions（`.github/workflows/db-push-prd.yml`）が承認ゲート付きで自動適用。スキーマドリフト禁止のため master マージで自動同期される

```bash
# dev への適用は手動（レム実施）
pnpm db:push   # = supabase db push (リンク先 = dev)
```

prd への適用は PR をマージするだけ。直前に `supabase link` を prd へ切り替える手動運用は **#268 以降不要**。手動で prd に link して push する従来運用は緊急時のフォールバックとして手順だけ残す（後述の rollback セクション参照）。

### prd 自動 db push ワークフロー（#268 で導入）

`.github/workflows/db-push-prd.yml` が master マージ時に prd Supabase へ migration を自動適用する。

#### トリガーと挙動

| イベント | 対象パス | 起動するジョブ | 動作 |
|---|---|---|---|
| `pull_request` (master 向け) | `supabase/migrations/**` 変更時のみ | `dry-run` | prd に link して `supabase db diff --linked --schema public` を実行。スキーマ差分を job summary に出力（書き込みなし） |
| `push` (master) | `supabase/migrations/**` 変更時のみ | `apply` | `prd-db-push` Environment 承認後に `supabase db push --include-all` で prd に migration 適用 |

migration を含まない PR / push ではワークフロー自体が起動しない（path filter）。

#### 必須 Secrets

| Name | 値の出どころ | 用途 |
|---|---|---|
| `SUPABASE_ACCESS_TOKEN` | [Supabase Account → Access Tokens](https://supabase.com/dashboard/account/tokens) で「High Q prd db push CI」名で発行 | CLI 認証 |
| `SUPABASE_PRD_PROJECT_REF` | prd プロジェクトの project-ref（1Password 管理） | `supabase link --project-ref` の引数 |
| `SUPABASE_DB_PASSWORD` | prd DB password（1Password 管理） | DB 接続認証。CLI に環境変数で渡す（コマンドライン引数では渡さない） |

#### Environment 承認ゲート（`prd-db-push`）

GitHub Settings → Environments → `prd-db-push` に Required reviewers として翔太郎くん（Owner）を登録する。apply ジョブはこの Environment を要求するため、master push のたびに翔太郎くんが Approve するまで適用は開始されない。安全側に倒した設計で、grep ベースの「危険操作のみ承認」案は採用せず、全本適用で承認を要求する。

#### 通知

明示的な Slack / Sentry 連携は持たない。GitHub Actions 標準のジョブ失敗通知メールが翔太郎くん（Owner）に届く前提で運用する。リポジトリ Notification 設定で「Actions: Failed workflows only」相当が有効になっていること。

#### dry-run の見方

PR の Actions タブで `prd Supabase db push` ワークフローの run → `dry-run` ジョブ → **Summary** に「Migration files in this PR」と「Schema diff vs prd (public schema)」が表示される。マージ前に翔太郎くんが目視確認する。

### prd db push rollback 手順（#268 で整備）

prd への migration 適用が壊れた場合の戻し方。状況に応じて 3 つの手段がある。

#### ① ワークフロー自体に問題があった場合 — ワークフロー revert

```bash
# 該当ワークフローを直近の正常コミットに戻す PR を作る
git checkout master && git pull
git checkout -b fix/<issue>-revert-db-push-prd
git revert <bad-commit>            # .github/workflows/db-push-prd.yml の問題コミットを戻す
git push -u origin HEAD
gh pr create --title "fix: revert db-push-prd workflow" --body "理由: <...>"
```

ワークフロー YAML 自体の問題（permissions / syntax / step 漏れ）はこちらで対応する。

#### ② prd の DB 状態が壊れた場合 — Supabase Daily Backup から restore

無料プランは過去 **7 日分** の Daily Backup を保持。

1. Supabase Dashboard → prd プロジェクト → **Database → Backups**
2. 戻したい時刻のバックアップを選択 → **Restore**
3. 数分待って restore 完了
4. アプリ側に古いキャッシュが残っている場合は Render Dashboard で各サービスを Re-deploy

**注意**: restore は破壊的操作。実施前に翔太郎くんが影響範囲（restore 時点以降の本番データ書き込みが消える）を理解した上で実施する。Phase 1 段階ではユーザー数が少なく許容範囲だが、運用拡大後は Point-in-Time Recovery（Pro プラン以上）を検討する。

#### ③ 部分的に壊れた場合 — 手動ロールバック migration を発行

DROP した列を取り戻したい、構造の一部だけ戻したい、といったケースは forward-only 方針に従って「打ち消し migration」を新規追加する。

```bash
# 1. レム or 翔太郎くんが新規 migration を作る
pnpm exec supabase migration new revert_<対象>

# 2. supabase/migrations/<timestamp>_revert_<対象>.sql に逆向き SQL を書く
#    例: 削除した列を ADD COLUMN し直す等

# 3. dev で確認
pnpm db:push

# 4. PR を作って通常フローで master マージ
#    → db-push-prd.yml が自動で prd に適用する
```

DROP した列に格納されていたデータは戻らない（ロールバック migration は構造だけ戻す）。データ復旧は ② の Daily Backup restore と組み合わせる。

## Supabase Edge Functions（#189 で導入）

`supabase/functions/<name>/index.ts` に Edge Function を配置し、`supabase functions deploy` でデプロイする。共通モジュールは `supabase/functions/_shared/` に置く。

現在の Function 一覧:

| Function 名 | 役割 | JWT 検証 | エンドポイント |
|---|---|---|---|
| `request-signup` | 「ゼロ滞留」signup フローのコード発行（#189） | OFF（未認証ユーザーが叩く） | `https://<project-ref>.supabase.co/functions/v1/request-signup` |
| `verify-signup` | 同フローのコード検証 + auth.users / members 一括作成（#189） | OFF | `https://<project-ref>.supabase.co/functions/v1/verify-signup` |
| `koto-lottery-line-webhook` | 江東区の体育館抽選の LINE 返信を受け、承認を記録して申込ジョブ（`court-lottery-apply-koto.yml`）を起動する（#399）。**dev だけに置く** | OFF（LINE から呼ばれる。`X-Line-Signature` の署名検証で守る） | `https://ydkejnlivlzypizrmhwh.supabase.co/functions/v1/koto-lottery-line-webhook`（LINE Developers の Webhook URL に登録） |

### デプロイ手順

```bash
# dev / prd 共通。--project-ref を切り替えて両方に同じ手順を適用する。
pnpm exec supabase functions deploy request-signup --project-ref <project-ref> --no-verify-jwt
pnpm exec supabase functions deploy verify-signup  --project-ref <project-ref> --no-verify-jwt
```

`--no-verify-jwt` を付けるのは未認証ユーザーが直接呼び出すフロー（signup）だから。認証済みユーザー向け Function を追加する際はこのフラグを外す。

`koto-lottery-line-webhook` は dev の Supabase にだけデプロイする（prd にはデプロイしない）。会員データのある本番に、公開の入口と申込用の鍵（GitHub token）を持ち込まないため。詳細は `openspec/changes/archive/2026-12-23-koto-lottery-line-approval-apply/design.md` 決定 1。

```bash
pnpm exec supabase functions deploy koto-lottery-line-webhook --project-ref ydkejnlivlzypizrmhwh --no-verify-jwt
```

### Edge Function Secrets

Supabase Dashboard → Edge Functions → Secrets に以下を登録する MUST:

| Name | 値 | 用途 |
|---|---|---|
| `GMAIL_USER` | `high.q.volleyball@gmail.com` | Gmail SMTP 送信元 |
| `GMAIL_APP_PASSWORD` | Google アプリパスワード（16 文字） | Gmail SMTP 認証 |
| `OWNER_NOTIFICATION_EMAIL` | オーナー受信用アドレス（例: `high.q.volleyball@gmail.com`） | 本人確認書類 pending 発生時のオーナー通知先（#284 / `send-identity-document-pending-notification`）。未設定時は通知 skip + ログ出力 |
| `ADMIN_BASE_URL` | dev: `http://localhost:5173` (ローカル admin / reservation 同時起動時は `5174`) / preview: 該当 PR の admin Preview URL (任意設定) / 本番: `https://high-q-admin.onrender.com` | 本人確認 pending 通知メールの admin 詳細画面リンク base。未設定時は本番既定値にフォールバック。dev は admin を Render にデプロイしておらずローカル常駐のため localhost を指す |
| `RESERVATION_BASE_URL` | dev: `https://high-q-reservation-dev.onrender.com` / 本番: `https://high-q-reservation.onrender.com` | 予約完了 / キャンセル / イベント中止メールのマイページ URL base。未設定時は本番既定値にフォールバック |
| `MAIL_SUPPRESS_SEND` | dev / preview: `true` / 本番: 未設定 (false 相当) | dev / preview で会員 / オーナー宛実送信を一律抑制 |
| `MAIL_ALLOWED_RECIPIENTS` | preview で翔太郎くん自身宛のみ実送信したいとき: 該当アドレスをカンマ区切り。通常は未設定 | 抑制モードを使わず allowList で限定送信したい場合の補助 |

`koto-lottery-line-webhook` 用（dev の Supabase にだけ登録する・#399）:

| Name | 値 | 用途 |
|---|---|---|
| `KOTO_LINE_CHANNEL_SECRET` | LINE Developers の Channel secret（空き枠通知と同じ公式アカウント） | webhook の署名検証。未設定なら全リクエストを 401 で拒否する |
| `KOTO_LINE_CHANNEL_TOKEN` | GitHub Secrets の `KOTO_LINE_CHANNEL_TOKEN` と同じ値 | LINE の reply API で返事する |
| `KOTO_LINE_OWNER_USER_ID` | GitHub Secrets の `KOTO_LINE_TO_USER_ID` と同じ値 | オーナー本人の返信だけを受け付ける |
| `KOTO_GITHUB_DISPATCH_TOKEN` | fine-grained personal access token（対象: このリポジトリのみ・権限: Actions の Read and write のみ） | 申込ジョブの workflow_dispatch。期限が切れると返信への返事が「申込を始められませんでした」になる |
| `KOTO_LOTTERY_APPLY_DRY_RUN` | `1`（任意） | 申込ジョブを dry-run で起動する（確定しない）。本番前の確認やサイト改修が疑わしいときに使う |

`SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` は Supabase が自動注入するため設定不要。

`MAIL_FROM_NAME` 等の**日本語含む値は Secret に登録しない**：Supabase Dashboard の Secret 入力欄で日本語マルチバイト文字が U+FFFD に壊れる事象あり。日本語含むブランド名は `supabase/functions/_shared/mailer.ts` のソースコード内ハードコードで運用する。

### Gmail アプリパスワード発行手順

詳細手順は `docs/06-品質・セキュリティ/10-メール送信設定SOP.md` 参照。要点:

1. Google アカウント `high.q.volleyball@gmail.com` で 2 要素認証を有効化
2. `https://myaccount.google.com/apppasswords` で「High Q Edge Functions」等の判別名を付けて発行
3. 発行された 16 文字を Supabase Dashboard → Edge Functions → Secrets の `GMAIL_APP_PASSWORD` として登録
4. **重要**: Supabase Auth の SMTP 設定（既存運用）に登録されているアプリパスワードと**同じ値で問題ないが、Edge Function には別途登録**する必要がある（Auth 設定と Edge Function は別系統で credentials を管理する）

### service_role の table GRANT 補正（#189 で発見）

Phase 1 の `20260429000000_table_grants.sql` では anon / authenticated への GRANT のみ行っており、service_role には明示 GRANT が無く、Edge Function から `members` 等を直接 SELECT すると `permission denied` で失敗する事象があった。

`20260511000100_grant_service_role.sql` で全 public schema テーブルに対し service_role に CRUD 権限を付与済み。新規テーブル追加時は `alter default privileges in schema public grant ... to service_role` が効くため通常は再度の GRANT 不要だが、`signup_pending` のように個別 REVOKE する特殊テーブルでは service_role には GRANT を残すこと。

## 江東区スポーツネットのジョブの起動（pg_cron・#422 で導入）

空き枠チェック（`court-crawler-koto.yml`）と抽選の候補通知（`court-lottery-koto.yml`）は、GitHub Actions の定期実行（schedule）を使わず、**dev の Supabase の pg_cron が workflow_dispatch で起動する**。GitHub の定期実行は混雑で大きく間引かれ（空き枠チェックは予定 週 378 回に対し 週 13〜36 回）、候補通知も数時間遅れて停止時間帯にずれ込んだため。API で頼む起動は間引かれない。抽選の申込（`court-lottery-apply-koto.yml`）は LINE 返信窓口（Edge Function）が起動する（#399）。

| 定時実行（`cron.job` の名前） | cron（UTC） | 時刻（JST） | 起動するワークフローと入力 |
|---|---|---|---|
| `koto-court-crawl` | `*/20 21-23,0-14 * * *` | 6:00〜23:40 の 20 分ごと | `court-crawler-koto.yml`（`scheduled=true`） |
| `koto-lottery-notify` | `5 11 27-31 * *` | 27〜31 日の 20:05 | `court-lottery-koto.yml`（`scheduled=true`・`mode=notify`。前日・末日でなければスクリプトが何もせず終わる） |
| `koto-lottery-remind` | `35 13 28-31 * *` | 28〜31 日の 22:35 | `court-lottery-koto.yml`（`scheduled=true`・`mode=remind`） |

手動実行（Actions の画面・`gh workflow run`）は `scheduled=false` のまま使う。候補通知の手動実行は日付に関係なく動く。

### 置き場所と流し方（dev だけ・migration にしない）

SQL は `supabase/ops/koto-dispatch/` にあり、**dev の Supabase にだけ流す**（prd には流さない）。migration にすると商用稼働中の prd に使わない拡張と空回りする定時実行が入るため。どのファイルも何度流しても同じ状態になる。流す前に `supabase/.temp/project-ref` が dev（`ydkejnlivlzypizrmhwh`）であることを確かめる。

```bash
# 1. 拡張（pg_cron / pg_net）と起動を頼む関数 koto_ops.dispatch_workflow を入れる
pnpm exec supabase db query --linked --file supabase/ops/koto-dispatch/01_setup.sql
# 2. 定時実行を登録する（ワークフローの scheduled 入力が master にあること。無いと GitHub が 422 で断る）
pnpm exec supabase db query --linked --file supabase/ops/koto-dispatch/02_schedule.sql
# 確認: 登録内容・直近 24 時間の実行記録・GitHub の返事（204 が成功）
pnpm exec supabase db query --linked --file supabase/ops/koto-dispatch/verify.sql
# 戻す: 定時実行を外し、ワークフローの変更を revert する PR で GitHub の定期実行に戻す
pnpm exec supabase db query --linked --file supabase/ops/koto-dispatch/03_unschedule.sql
```

**dev の Supabase を作り直したら、Vault への登録 → `01_setup` → `02_schedule` の順に流し直す。**

関数 `koto_ops.dispatch_workflow` は Data API に出ないスキーマにあり、実行できるのは postgres だけ（anon / authenticated / service_role からは取り上げている）。起動できるのは上の 2 つのワークフローだけ。

### 起動用トークン（Vault）

| Vault の名前 | 値 | 期限 |
|---|---|---|
| `koto_github_dispatch_token` | fine-grained personal access token（対象: このリポジトリのみ・権限: Actions の Read and write のみ）。LINE 返信窓口の `KOTO_GITHUB_DISPATCH_TOKEN` とは別のトークン 無期限（2026-12-31 作成・トークン名 `koto-pg-cron-dispatch`） |

- 登録・更新は翔太郎くんが dev の Supabase Dashboard の Vault 画面（Integrations → Vault）から行う。SQL Editor で `vault.create_secret` を打つと履歴に値が残るので使わない
- トークンは関数が呼ばれるたびに Vault から読む。定時実行の記録（`cron.job`・`cron.job_run_details`）にはトークンは入らない
- 無期限なので期限切れでは止まらない。代わりに、漏れた疑いがあれば GitHub でトークンを取り消し、作り直して Vault の値を差し替える（権限はこのリポジトリの Actions の起動だけで、起動されるのは master のコードと決まった入力だけ）
- 取り消し・差し替えの途中は起動が止まり、下の見張りが知らせる

### 途絶えの見張り（Sentry Cron Monitor）

空き枠チェックは定時実行から起動されたとき、Sentry の Cron Monitor `court-crawler-koto` に始まりと終わりを報告する（`packages/court-crawler/src/notify/cron-monitor.ts`。見張りの設定はコードから作る・更新する）。予定の時刻（JST 6:00〜23:40 の 20 分ごと・10 分の猶予）に 3 回続けて報告が来なければ Sentry が Issue にして知らせる。トークンの期限切れ・Vault・pg_cron・pg_net・GitHub のどこで止まっても同じ形で気づける。候補通知は同じ経路で起動するため、専用の見張りは付けていない。

知らせが来たら、まず `verify.sql` で定時実行の記録（`status` が `failed` なら関数の例外・Vault の問題）と GitHub の返事（401 / 403 ならトークン、422 ならワークフローの入力）を見る。GitHub の返事は pg_net に 6 時間しか残らない。
