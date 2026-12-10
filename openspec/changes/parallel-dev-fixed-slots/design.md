## Context

- 並列開発の仕組みは #328 で入れた `scripts/dev/setup-worktree.sh` / `teardown-worktree.sh` と、`start-parallel-dev` Skill、並列開発ガイドからなる。作業場所は `../high-q-volleyball-wt-<issue>` で、Issue ごとに作って Issue ごとに消す前提になっている。
- ポートは「既存 worktree の数 N」から `5173 + 100*N` で計算している。そのため、前の worktree が残っているかどうかで番号が変わる。dev ログインのリダイレクト先に登録されているのは 5173/5174（メイン）と 5273/5274 だけ。
- 実際の運用は「slot A / slot B」という固定の作業場所を Issue をまたいで使い回す形で、VS Code のウィンドウも slot 単位で見分けている。
- worktree には gitignore 済みのローカル専用ファイル（`.env.local` / `.claude/settings.local.json` / `supabase/.temp`）が引き継がれず、今は手でコピーしている。
- 片付けスクリプトのマージ判定は `git branch --merged` の出力を `^[ *]+<branch>$` で照合している。別の worktree で checkout 中のブランチは行頭が `+` になるので照合に失敗し、マージ済みでも「未マージ」になる。このリポジトリの PR はマージコミットで取り込んでいる（例: "Merge pull request #397"）ので、祖先かどうかで判定できる。
- Claude の Bash 環境（zsh）では、pnpm がある `~/.nodebrew/current/bin` が PATH に入っていない。`.bash_profile` にしか書かれていないため。setup は pnpm install の段階で失敗し、作りかけの worktree が残る。

## Goals / Non-Goals

**Goals:**
- slot（A / B）の名前・場所・ポート・ウィンドウ名を固定し、Issue をまたいで変えない
- 同じ slot の中で次の Issue へ切り替えられる（前の Issue のブランチがマージ済みなら一緒に片付ける）
- ローカル専用ファイルは複製せず、メインの実体を参照する
- マージ判定の誤りをなくし、マージ済みなら `--force` を不要にする
- 前提ツールが足りないときは、何も作らずに止める
- 立ち上げ済みの #401 / #355 の作業場所を、作業内容を失わずに slot へ移す

**Non-Goals:**
- 3 本目以降の slot（運用は 2 並列まで。必要になったら許可する slot 名を増やす）
- メインツリー（`high-q-volleyball`）の扱いの変更。メインは slot ではなく、ポートも 5173〜5175 のまま
- dev DB や OpenSpec の衝突回避ルールの変更（今のルールを引き継ぐ）
- スクワッシュマージを使った場合の判定（今の運用ではマージコミットのみ。祖先判定で拾えないときは「未マージ」扱いにして、安全な側に倒す）

## Decisions

### D1. slot は A / B の 2 つ、場所は `../high-q-volleyball-slot-a` / `-slot-b`

slot 名は `a` / `b` だけを受け付ける（大文字も可）。名前に Issue 番号を含めないので、同じ場所を使い回せる。
- 代替案: Issue ごとの作業場所のまま、ウィンドウ名だけ slot にする → 毎回フォルダが変わり、VS Code のウィンドウや Claude のセッション履歴が Issue ごとに分かれる。使い回しにならないので却下。

### D2. ポートは slot ごとの固定表

| | admin | reservation | lp |
|---|---|---|---|
| メイン | 5173 | 5174 | 5175 |
| slot A | 5273 | 5274 | 5275 |
| slot B | 5373 | 5374 | 5375 |

worktree の数からは計算せず、slot 名から引く。slot A は今の「1 本目」と同じ番号なので、dev ログインの登録をそのまま使える。slot B の 5373 / 5374 は、dev Supabase の Redirect URLs に追加登録する（Dashboard での手作業）。
- 代替案: 数から計算する今の方式 → 他の worktree の有無で番号がずれる。却下。

### D3. スクリプト名はそのままで、引数を slot 単位にする

- `setup-worktree.sh <a|b> <issue> <slug> [--type=feature|fix|chore] [--force-main] [--open-vscode]`
  - **slot が無い**: `origin/master` を起点に新しいブランチを作り、slot を作成する
  - **slot がある**: slot の中でブランチを切り替える
    - 未コミットの変更や未追跡のファイルがあれば、一覧を出して止める。何も変更しない
    - 指定したブランチがローカルに既にあれば、それに切り替える（中断した Issue の再開）
    - 無ければ `origin/master` を起点に新しく作る
    - 切り替える前のブランチが `origin/master` の祖先なら（マージ済み）、ローカルブランチを削除する。そうでなければ残して、その旨を表示する
    - コミットが 1 つも無いブランチも祖先判定に当たるので、同じく削除する。失う内容が無く、再開時は最新の master から作り直せばよいため。表示は「コミットなし」として、「マージ済み」と区別する（作成時点の reflog と先端を比べて判定する。Apply の試走で判明）
  - **slot が既に指定ブランチ上にある**: 切り替えずに、下の共通処理だけをやり直す（移行や設定の修復に使う）
  - **共通処理**: ローカル専用ファイルのリンク（D5）→ ウィンドウ名（D6）→ `pnpm install` → 任意で VS Code を起動 → 案内を表示
  - 新しいブランチは `--no-track` で作る。今は `origin/master` を追跡してしまい、`git push` の行き先として紛らわしいため
  - 同じ Issue 番号のブランチがもう一方の slot で checkout 中なら、エラーにする（git の二重 checkout 制約を、先に分かりやすく伝える）
- `teardown-worktree.sh <a|b> [--force]`: slot そのものを削除する。普段の Issue 切り替えでは使わない
- 代替案: `slot.sh` という新しいコマンドを作る → CLAUDE.md・Skill・ガイドの参照先が増えるだけなので、名前は据え置く。引数は変わるが、使うのは翔太郎くんと Claude だけ。

### D4. マージ判定は `git merge-base --is-ancestor <branch> origin/master`

判定の前に `git fetch origin` で最新化する。worktree での checkout 状態に左右されない。setup で前のブランチを片付けるときも、同じ判定を使う。

### D5. ローカル専用ファイルは、メインの実体へのシンボリックリンク（絶対パス）

対象は次の 3 つ。

| ファイル | 用途 |
|---|---|
| `.env.local` | Vite / dev ログインの環境変数 |
| `.claude/settings.local.json` | Claude の許可設定 |
| `supabase/.temp` | dev プロジェクトへの link 情報 |

- メインに実体が無いものは飛ばして、その旨を表示する
- slot 側に正しいリンクが既にあれば、何もしない
- slot 側にリンクではない実ファイルがあれば、上書きせず警告する（内容を失わないため）
- `.env.migration`（一度きりの移行用の秘密情報）は対象にしない。広げる理由がない
- スクリプトはファイルの中身を読まない。リンクを張るだけ
- 3 つとも gitignore 済みなので、slot の git 差分には出ない
- 代替案 1: コピー → 複製が増え、更新が食い違う。却下
- 代替案 2: Claude の追加ディレクトリ設定でメインを読めるようにする → Vite や Supabase CLI は読みに行かないので、解決にならない。却下

### D6. VS Code のウィンドウ名は、slot の `.vscode/settings.json` の `window.title` で `slot A` / `slot B`

`.vscode` は gitignore 済み。ファイルが無ければ作る。既にあって `window.title` が無ければ、上書きせず警告する。Issue 番号は入れない（slot は使い回すため）。

### D7. 前提ツールを事前に確認する

`git` と `pnpm` が使えるかを、引数を検証した直後・何かを作る前に確認する。無ければ、何も作らずに止める。そのとき、よくある原因（nodebrew の PATH 未設定）を表示する。スクリプトには nodebrew の場所を書かない。端末ごとに違うため。翔太郎くんの環境の PATH は、`~/.zshenv` に追記して直す（リポジトリ外なので、了承を得てから行う）。

### D8. 移行は `git worktree move` + setup の「やり直し」

- `wt-401` は `slot-a` へ、`wt-355` は `slot-b` へ移す。ブランチ・未コミットの内容・既に張ったリンクとウィンドウ名は、そのまま移る
- 移した後に、同じ Issue で setup を実行し、「やり直し」の経路で `pnpm install` を走らせる。node_modules 内に絶対パスが残っている可能性があるため
- 開いている VS Code のウィンドウと、その場所で起動した Claude セッションは、新しい場所で開き直す

## Risks / Trade-offs

- [Risk] `supabase/.temp` を共有するので、slot で `supabase link` するとメインの link も変わる → dev プロジェクトは 1 つだけで、prd への link は CI 経由の運用なので、むしろ同期されるのが望ましい。ガイドに明記する。
- [Risk] `.claude/settings.local.json` を共有するので、slot で許可した内容がメインにも効く → 許可設定は人に紐づくもので、1 か所で管理したいという意図どおり。
- [Risk] メインの `.env.local` を消すと、全 slot のリンクが切れる → slot での起動時にエラーで気づける。setup をやり直せば、リンクを張り直したことが表示される。
- [Risk] 切り替え時の「未追跡ファイルがあれば止める」は厳しめ → 作業の取りこぼしを防ぐのを優先する。止まったときに一覧を出すので、commit / 移動 / 削除を判断できる。
- [Trade-off] 引数が変わる（BREAKING）→ 使うのは翔太郎くんと Claude だけ。Skill とガイドを同じ PR で更新する。
- [Trade-off] シェルスクリプトに自動テストは無い → 実際の slot での試走（切り替え・再開・やり直し・エラー経路）で確認する。

## Migration Plan

1. スクリプトを更新する
2. `wt-401` と `wt-355` を slot A / B へ移し、setup のやり直しで仕上げる
3. slot B のポートを dev Supabase の Redirect URLs に登録する（翔太郎くんが Dashboard で行う）
4. ガイド / Skill / CLAUDE.md を更新する

戻すときは、スクリプトを revert し、`git worktree move` で元の名前に戻す。リンクとウィンドウ名は gitignore 済みのファイルなので、残っていても害はない。

## Open Questions

- なし（`~/.zshenv` への PATH 追記は、Apply 時に翔太郎くんの了承を得てから行う）
