# parallel-development-workflow Specification

## Purpose

2 並列 worktree 開発を「誰でも・別セッションでも・別端末でも同じ手順で再現できる」状態にする運用規約。`git worktree` の同一ブランチ二重 checkout 不可制約、dev Supabase 1 個制約、OpenSpec change の merge 衝突制約を、スクリプト / Skill / ガイドへ機械的に固定する。
## Requirements
### Requirement: worktree セットアップスクリプト

システムは `scripts/dev/setup-worktree.sh <a|b> <issue番号> <slug> [--type=feature|fix|chore] [--force-main] [--open-vscode]` を提供し、固定の slot（A / B）を 1 コマンドで用意・切り替えできるようにする SHALL。slot の場所はリポジトリ root の親階層の `high-q-volleyball-slot-a` / `high-q-volleyball-slot-b` に固定 SHALL し、Issue 番号で作業場所を作り分けてはならない MUST NOT。スクリプトは slot の作成またはブランチ切り替え、ローカル専用ファイルの参照設定、ウィンドウ名の設定、`pnpm install`、ポートと起動コマンドの案内を一括で実行 SHALL する。

#### Scenario: slot の新規作成

- **WHEN** slot A がまだ無い状態で、開発者が `scripts/dev/setup-worktree.sh a 329 add-foo --type=feature` を実行する
- **THEN** スクリプトは `origin/master` を起点に、追跡先を持たない `feature/329-add-foo` ブランチで `high-q-volleyball-slot-a` を作成し、`pnpm install` を完了し、slot A の固定ポートと起動コマンド・URL を標準出力に表示する

#### Scenario: slot 内での次の Issue への切り替え

- **WHEN** slot A が未コミットの変更・未追跡のファイルの無い状態で、開発者が別の Issue 番号で setup を実行する
- **THEN** スクリプトは新しい slot を作らず、slot A の中で `origin/master` を起点にした新しいブランチへ切り替える

#### Scenario: 切り替え前のブランチの片付け

- **WHEN** slot 内でブランチを切り替え、切り替える前のブランチが `origin/master` の祖先である
- **THEN** スクリプトは切り替える前のローカルブランチを削除し、削除したことを表示する。祖先でない場合は、削除せずに残したことを表示する

#### Scenario: 中断した Issue の再開

- **WHEN** 指定したブランチがローカルに既に存在し、どの作業場所でも checkout されていない
- **THEN** スクリプトはブランチを新しく作らず、そのブランチへ切り替える

#### Scenario: 作業中の slot の保護

- **WHEN** 切り替え対象の slot に未コミットの変更または未追跡のファイルがある
- **THEN** スクリプトは該当ファイルの一覧を表示して非ゼロで終了し、ブランチの切り替えや削除を一切行わない

#### Scenario: 同じブランチ上での設定のやり直し

- **WHEN** slot が既に指定ブランチを checkout している状態で、同じ引数で setup を実行する
- **THEN** スクリプトはブランチを切り替えず、ローカル専用ファイルの参照・ウィンドウ名・`pnpm install`・案内だけをやり直す

#### Scenario: master の事前同期

- **WHEN** スクリプトが起動する
- **THEN** スクリプトは `git fetch origin` を実行して `origin/master` 最新を取得してからブランチを切り、古い master を起点にしない

#### Scenario: slot ごとの固定ポート

- **WHEN** スクリプトがポートを案内する
- **THEN** ポートは他の作業場所の有無に関係なく、slot A は admin 5273 / reservation 5274 / lp 5275、slot B は admin 5373 / reservation 5374 / lp 5375 である

#### Scenario: 入力検証

- **WHEN** slot 名が `a` / `b`（大文字可）以外、または Issue 番号が数値でない、または slug が空か `[a-z0-9-]+` 以外、または `--type` が `feature|fix|chore` 以外
- **THEN** スクリプトはエラーメッセージを出力して非ゼロで終了し、slot や branch を一切作成・変更しない

#### Scenario: 前提ツールの事前確認

- **WHEN** `git` または `pnpm` がコマンドとして見つからない
- **THEN** スクリプトは slot やブランチを作成・変更する前に、不足しているツールと PATH 設定の確認を促すメッセージを出力して非ゼロで終了する

#### Scenario: もう一方の slot との重複防止

- **WHEN** 指定したブランチが、もう一方の slot で checkout 中である
- **THEN** スクリプトはどの slot で使用中かを表示してエラー終了し、どちらの slot も変更しない

### Requirement: worktree teardown スクリプト

システムは `scripts/dev/teardown-worktree.sh <a|b> [--force]` を提供し、slot そのものと、そのブランチを安全に削除できるようにする SHALL。マージ済みかどうかは、ブランチが `origin/master` の祖先であるかで判定 SHALL し、別の作業場所での checkout 状態によって判定が変わってはならない MUST NOT。マージ未完了の slot は `--force` 明示がない限り削除してはならない MUST NOT。

#### Scenario: マージ済み slot の正常削除

- **WHEN** `origin/master` の祖先であるブランチを checkout している slot に対し、teardown スクリプトを実行する
- **THEN** スクリプトは `--force` 無しで slot を削除し、ローカルブランチを削除し、結果を標準出力に報告する

#### Scenario: マージ未完了時の保護

- **WHEN** ブランチが `origin/master` の祖先でない slot に対し、`--force` 無しで teardown を実行する
- **THEN** スクリプトはマージ未完了を警告して非ゼロで終了し、slot とブランチを保持する

#### Scenario: 強制削除

- **WHEN** マージ未完了状態で、`--force` 付きで teardown を実行する
- **THEN** スクリプトは警告を出力したうえで、slot とブランチを削除する

### Requirement: 並列開発開始 Skill

Claude は並列開発開始の意図（「slot A / B を立ち上げて」「worktree 作って」等）を検知したとき、`.claude/skills/start-parallel-dev/` Skill を起動 SHALL し、master 占有禁止 / 同期手順 / ポート規約 / dev DB 衝突回避 / OpenSpec 衝突回避の運用ルールを案内 SHALL したうえで、slot 名を指定した setup-worktree.sh の呼び出しに繋ぐ MUST。

#### Scenario: Skill 起動

- **WHEN** 開発者が「slot A を立ち上げて」「2 並列開発を始めたい」「worktree 作って」等の意図を示す
- **THEN** Claude は start-parallel-dev Skill を起動し、運用ルールと、slot 名を含む setup-worktree.sh の引数を案内する

#### Scenario: master 占有警告

- **WHEN** 現在のリポジトリのメイン作業ディレクトリが master を checkout している
- **THEN** Skill は「メイン側も feature ブランチへ移動するか、メイン側を bare 化する必要がある」旨を警告に含める

#### Scenario: dev DB 衝突警告

- **WHEN** 進行中の OpenSpec change が migration を含む、または新規の slot で migration を含む change を扱う予定が宣言される
- **THEN** Skill は dev Supabase は 1 個しかないため migration を含む change は 2 並列で走らせない旨を警告する

#### Scenario: OpenSpec 衝突警告

- **WHEN** 進行中の OpenSpec change が編集中の capability spec を、新規の slot でも編集する予定が宣言される
- **THEN** Skill は同一 capability の同時編集は merge 衝突を招くため避けるよう警告する

#### Scenario: メインの未追跡 change の引き継ぎ

- **WHEN** slot で進める OpenSpec change が、メインに未追跡のまま置かれている
- **THEN** Skill はその change をコピーではなく slot へ移動するよう案内し、メインと slot で同じ change が重複しないようにする

### Requirement: 動作確認案内 Skill

Claude は実装完了時に `.claude/skills/verify-locally/` Skill を起動 SHALL し、影響画面の URL と動作確認シナリオを機械生成 SHALL する。URL は推測ではなく `router.ts` / pages の実コードを Read して確定 MUST する。

#### Scenario: Skill 起動

- **WHEN** 開発者が「動作確認案内して」「ローカルで試したい」等の意図を示す、または PR 完成報告のタイミング
- **THEN** Claude は verify-locally Skill を起動し、起動コマンド・URL・主要シナリオ・探索的試験観点を出力する

#### Scenario: URL の根拠特定

- **WHEN** Skill が URL を案内する
- **THEN** Skill は対象アプリの `router.ts` または `pages/` を Read し、パスの実在を確認してから URL を案内する (記憶や推測で出さない)

#### Scenario: 探索的試験観点の網羅

- **WHEN** Skill が試験観点を出力する
- **THEN** 出力は最低限以下を含む: Loading 状態 / Empty 状態 / Error 状態 / Success 状態 / a11y (キーボード操作・focus ring・aria) / モバイル表示 / 権限 (別ロールでの可視性)

### Requirement: 並列開発ガイド

`docs/03-アーキテクチャ/07-並列開発ガイド.md` は並列開発の全体像（slot の配置と使い回し / ブランチ運用 / ポート規約 / ローカル専用ファイルの共有 / Supabase / OpenSpec / スクリプト / Skill）を網羅 SHALL し、CLAUDE.md から 1 行参照される MUST。

#### Scenario: ガイドの所在

- **WHEN** 開発者または別 Claude セッションが CLAUDE.md を読む
- **THEN** CLAUDE.md は `docs/03-アーキテクチャ/07-並列開発ガイド.md` への参照を含み、開発者は 1 ホップで全体像に到達できる

#### Scenario: スクリプトと Skill の整合

- **WHEN** ガイドがスクリプトや Skill の使い方を記述する
- **THEN** 記述された引数・コマンド・出力例・ポートは、実際の `scripts/dev/*.sh` および `.claude/skills/*/SKILL.md` と一致する

### Requirement: slot のローカル専用ファイル共有

setup-worktree.sh は、メインツリーにしかない gitignore 済みのローカル専用ファイル（`.env.local` / `.claude/settings.local.json` / `supabase/.temp`）を、複製せずメインの実体を指すシンボリックリンクとして slot に配置 SHALL する。スクリプトはこれらのファイルの内容を読んではならず MUST NOT、slot 側の実ファイルを上書きしてはならない MUST NOT。

#### Scenario: リンクの新規配置

- **WHEN** メインに対象ファイルの実体があり、slot 側に同名のファイルが無い
- **THEN** スクリプトはメインの実体を絶対パスで指すシンボリックリンクを slot に作成する

#### Scenario: メインに実体が無い

- **WHEN** メインに対象ファイルの実体が無い
- **THEN** スクリプトはそのファイルのリンクを作らず、飛ばしたことを表示して処理を続ける

#### Scenario: slot 側の実ファイルの保護

- **WHEN** slot 側に、シンボリックリンクではない同名の実ファイルがある
- **THEN** スクリプトは上書きせずに警告を表示し、処理を続ける

#### Scenario: git 差分に出ない

- **WHEN** リンクの配置後に slot で `git status` を確認する
- **THEN** 配置したリンクは差分にも未追跡ファイルにも現れない

### Requirement: slot のウィンドウ名

setup-worktree.sh は、slot の `.vscode/settings.json`（gitignore 済み）の `window.title` を `slot A` / `slot B` に設定 SHALL し、Issue をまたいでも同じウィンドウ名にする MUST。

#### Scenario: ウィンドウ名の設定

- **WHEN** slot に `.vscode/settings.json` が無い状態で setup を実行する
- **THEN** スクリプトは `window.title` を slot 名（例: `slot A`）にした `.vscode/settings.json` を作成する

#### Scenario: 既存設定の保護

- **WHEN** slot に `window.title` を含まない `.vscode/settings.json` が既にある
- **THEN** スクリプトはファイルを上書きせず、`window.title` を手で追加するよう警告する

### Requirement: 開発サーバーの既定ポート

lp / admin / reservation の開発サーバー設定は、メインツリーのポート（lp 5175 / admin 5173 / reservation 5174）を既定値として持つ SHALL。既定値のポートが使用中のとき、開発サーバーは空きポートへ自動で移ってはならず MUST NOT、エラーで起動を止める SHALL。slot では起動時の `--port` 指定が既定値より優先され、slot のポートで起動する SHALL。

#### Scenario: メインで --port 無しで起動する

- **WHEN** 開発者がメインツリーで lp / admin / reservation の開発サーバーを `--port` を付けずに起動する
- **THEN** それぞれ lp 5175 / admin 5173 / reservation 5174 で起動し、lp と admin を同時に起動しても衝突しない

#### Scenario: 既定ポートが使用中

- **WHEN** 既定値のポートを別のプロセスが使用している状態で、開発者が `--port` を付けずに開発サーバーを起動する
- **THEN** 開発サーバーは別のポートへ移らず、ポートが使用中である旨のエラーで起動を止める

#### Scenario: slot で --port を付けて起動する

- **WHEN** 開発者が slot B で `pnpm --filter @high-q/lp dev --port 5375` を実行する
- **THEN** lp は設定の既定値ではなく 5375 で起動する

