## 1. setup-worktree.sh を slot 単位にする

- [x] 1.1 引数を `<a|b> <issue> <slug> [--type=feature|fix|chore] [--force-main] [--open-vscode]` に変更し、検証を足す。slot は `a|b`（大文字は小文字に正規化）、Issue は `^[0-9]+$`、slug は `^[a-z0-9-]+$`、type は allowlist。usage と冒頭コメントも更新する
- [x] 1.2 引数を検証した直後に、`command -v git` / `command -v pnpm` で前提ツールを確認する。無ければ何も作らずに exit 1 し、PATH 設定（例: nodebrew）の確認を促すメッセージを出す
- [x] 1.3 slot の定数を定義する。場所 `${REPO_PARENT}/${REPO_NAME}-slot-<a|b>`、ポート（A: 5273/5274/5275、B: 5373/5374/5375）、表示名 `slot A` / `slot B`。worktree の数からポートを計算する処理は削除する
- [x] 1.4 `git fetch origin` の後に、目的のブランチ名 `<type>/<issue>-<slug>` を組み立てる。そのブランチがもう一方の slot（または別の worktree）で checkout 中なら、`git worktree list --porcelain` で場所を特定し、それを表示してエラー終了する
- [x] 1.5 slot が無い場合は新規作成する。ブランチがローカルに既にあれば `git worktree add <slot> <branch>`、無ければ `git worktree add --no-track -b <branch> <slot> origin/master`
- [x] 1.6 slot があり、目的のブランチと違う場合は切り替える
  - `git -C <slot> status --porcelain` が空でなければ一覧を出して exit 1（何も変更しない）
  - 既存ブランチなら `git -C <slot> switch <branch>`、無ければ `git -C <slot> switch --no-track -c <branch> origin/master`
  - 切り替える前のブランチが `git merge-base --is-ancestor <prev> origin/master` を満たせば `git branch -d <prev>` し、満たさなければ残した旨を表示する
- [x] 1.7 slot が既に目的のブランチ上にある場合は、切り替えをせず「やり直し」として共通処理へ進む
- [x] 1.8 共通処理として、ローカル専用ファイルのリンクを張る。対象は `.env.local` / `.claude/settings.local.json` / `supabase/.temp`
  - メインに実体が無ければ skip を表示する
  - 正しいリンクが既にあれば ok を表示する
  - 実ファイルがあれば WARN を出して上書きしない
  - それ以外は `ln -s <絶対パス>` で張る（親ディレクトリが無ければ `mkdir -p`）
  - 中身は読まない
- [x] 1.9 共通処理として、ウィンドウ名を設定する。`.vscode/settings.json` が無ければ `{"window.title": "slot A"}` で作成する。あって `window.title` を含まなければ WARN を出して上書きしない
- [x] 1.10 共通処理として、slot で `pnpm install` を実行し、`--open-vscode` 指定時は slot を新規ウィンドウで開く。そのあと完了サマリ（slot / branch / 片付けたブランチ / リンクの結果 / 起動コマンド / URL / 注意事項）を出す

## 2. teardown-worktree.sh を slot 単位にし、マージ判定を直す

- [x] 2.1 引数を `<a|b> [--force]` に変更し、slot の場所を特定する。usage と冒頭コメントも更新する
- [x] 2.2 マージ判定を `git fetch origin` → `git merge-base --is-ancestor <branch> origin/master` に置き換える（`git branch --merged` の文字列照合は削除する）
- [x] 2.3 削除の流れ（未マージ + `--force` 無しなら中断 / worktree remove / ブランチ削除 / サマリ）を、slot の表記に合わせて整える

## 3. 既存の作業場所を slot へ移す

- [x] 3.1 `wt-401` と `wt-355` の状態（ブランチ・未コミットの内容）を記録する。`git worktree move ../high-q-volleyball-wt-401 ../high-q-volleyball-slot-a` と、`wt-355` → `slot-b` を実行する
- [x] 3.2 `setup-worktree.sh a 401 identity-documents-pdf-grid-layout` と `setup-worktree.sh b 355 lp-fixed-port --type=fix` を「やり直し」として実行する。ブランチと未コミットの内容が 3.1 の記録と一致していることを確認する
- [x] 3.3 翔太郎くんに、VS Code のウィンドウと Claude セッションを新しい場所で開き直すよう案内する。あわせて、dev Supabase の Redirect URLs に slot B の `http://localhost:5373/**` / `http://localhost:5374/**` を登録するよう依頼する（既存の登録の書き方に合わせる）
- [x] 3.4 翔太郎くんの了承を得たうえで、`~/.zshenv` に `~/.nodebrew/current/bin` を PATH に足す 1 行を追記する（リポジトリ外。了承が無ければ skip し、その旨を記録する）

## 4. ドキュメント・Skill を更新する

- [x] 4.1 `docs/03-アーキテクチャ/07-並列開発ガイド.md` を slot 前提に書き換える。対象は §1 概要 / §2 配置 / §4 ポート（固定表と、§4.2 の登録ポートに slot B を追加）/ §7 スクリプト / §9 トラブルシューティング。ローカル専用ファイルの共有の節も追加する。共有の注意点（`supabase link` がメインにも効く等）と、メインの未追跡 change は slot へ「移動」する運用も書く
- [x] 4.2 `.claude/skills/start-parallel-dev/SKILL.md` を slot 前提に更新する。対象は起動トリガー（「slot A / B を立ち上げて」）/ 実行手順 / 完了報告テンプレ。未追跡 change の移動の案内も入れる
- [x] 4.3 `scripts/dev/dev-login.mjs` の usage コメントにあるポートの例を、slot 表記（slot A 5273/5274・slot B 5373/5374）に更新する
- [x] 4.4 `CLAUDE.md` の並列開発の 1 行を、「slot（A / B）」の表現に合わせて最小限だけ直す

## 5. 試走と最終確認

- [x] 5.1 エラー経路を確認する。不正な slot 名・不正な Issue 番号・PATH から pnpm を外した状態・もう一方の slot で使用中のブランチ指定で、それぞれ何も変更されずに非ゼロ終了すること
- [x] 5.2 切り替えと再開を試走する。slot B が clean であることを確認してから、`setup-worktree.sh b 99999 dogfood --type=chore` で切り替える（#355 のブランチは未マージなので残る）。次に `setup-worktree.sh b 355 lp-fixed-port --type=fix` で再開できることを確かめ、試走用のブランチを削除する
- [x] 5.3 dirty な slot での中断を試走する。slot B に一時ファイルを置いた状態で切り替えが拒否され、ブランチが変わらないことを確かめてから、一時ファイルを消す
- [x] 5.4 teardown のマージ判定を試走する。`origin/master` の祖先であるブランチで判定が「マージ済み」になることを、実際の削除は行わずに確認する（判定部分を単独で実行する）
- [x] 5.5 両 slot で `git status` にリンクと `.vscode` が現れないこと、slot A で dev ログイン（5273）が通ることを確認する
- [x] 5.6 `bash -n` で両スクリプトの構文を確認する。`openspec validate parallel-dev-fixed-slots --strict` が通ることを確認する

## 備考

- 3.1 / 3.2: 移行の前後で、両 slot のブランチ・HEAD・未コミットの内容が一致することを確認した。旧スクリプトで作ったため origin/master を追跡していた 2 ブランチは、`--unset-upstream` で追跡を外し、新しい方式に揃えた
- 3.3: slot A / B の VS Code ウィンドウを新しい場所で開き直した。slot B の Redirect URLs 登録は、完了報告で翔太郎くんに依頼する
- 3.4: 翔太郎くんの了承を得て、`~/.zshenv` に nodebrew の PATH を追記した（zsh で pnpm と node v22 が解決されることを確認済み）
- 4.x: `.claude/skills/verify-locally/SKILL.md` にも古いポートの計算式（wt-N）が残っていたので、slot の固定ポートに合わせて直した（ガイドと Skill の整合の要件のため）
- 5.1: 9 通り（不正な slot / Issue / slug / type、pnpm が PATH に無い、もう一方の slot で使用中、メインで使用中、teardown の不正な slot）が、すべて状態を変えずに exit 1 になることを確認した
- 5.2: 試走で、**コミットの無いブランチも origin/master の祖先として削除される**ことが判明した（fix/355 はコミット 0 件だったので、失った内容は無い）。失うものが無いので削除はそのままにし、表示を「削除しました（コミットなし）」に直して「マージ済み」と区別した（design D3 に追記）。空コミットを積んだ試走用ブランチで、未マージは残る・既存ブランチを再開できる、を確認したあと、試走用ブランチは削除した。slot B は fix/355（9cf569f・追跡先なし）に戻してある
- 5.4: 新しい判定では、slot A で checkout 中のブランチが「マージ済み」になった。旧方式（`git branch --merged` の照合）では同じブランチが `+` 接頭辞で「未マージ」と誤判定されることも、あわせて確かめた
- 5.5: slot A の admin が 5273 で起動し、HTTP 200 を返すことを確認した（`.env.local` はリンク経由で解決。中身は読んでいない）。dev ログインには service_role キーが要るので、ローカル確認として翔太郎くんに依頼する
- 3.4 追記: 翔太郎くんのローカル確認で、slot A のターミナルの `pnpm` が古い node v14 で動き、SyntaxError になった。原因は、`/etc/zprofile` の path_helper が `.zshenv` の並びを崩し、`/usr/local/bin/node` を前に戻していたこと。`~/.zshrc` にも同じ行を置く必要があるため、追記を翔太郎くんに依頼した（レムからの追記は許可されなかった）。ガイド §9.4 にも、この原因と対処を書いた
