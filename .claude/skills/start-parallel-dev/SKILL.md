---
name: start-parallel-dev
description: 並列開発 (固定の slot A / B + 別 Claude セッション) の開始・Issue 切り替えフロー。「slot A/B を立ち上げて」等で起動。master 占有禁止 / 同期手順 / ポート規約 / dev DB 衝突回避 / OpenSpec 衝突回避を必ず案内したうえで scripts/dev/setup-worktree.sh を呼ぶ。
metadata:
  author: high-q-volleyball
  version: "2.0"
---

# start-parallel-dev — 並列開発 (slot A / B) 開始フロー

## いつ使うか

翔太郎くんから次のような意図が示されたとき:

- 「slot A / B を立ち上げて」「slot A で #xxx をやって」
- 「2 並列で開発したい」「worktree 作って」「もう 1 つ別ブランチで動かしたい」
- 別 Claude セッションを立ち上げて並列で別 Issue に取り組む話が出たとき

**起動前に必ず本 Skill のチェックリストを通す。** 個別 memory ではなく Skill / スクリプト / docs が真実の源。

## slot の前提

- 並列の作業場所は **固定の slot A / slot B** (`../high-q-volleyball-slot-a` / `-slot-b`)。Issue をまたいで使い回す
- 次の Issue に移る時は、同じ slot の中でブランチを切り替える (新しいディレクトリは作らない)
- ポート・VS Code のウィンドウ名 (`slot A` / `slot B`) は slot ごとに固定
- `.env.local` / `.claude/settings.local.json` / `supabase/.temp` は setup がメインへのリンクを張る。**手でコピーしない・コピーを案内しない**

## 起動条件チェック

1. 着手する Issue 番号と、使う slot (A / B) が決まっている (Issue が無ければ `/create-issue` を先に起動。slot が不明なら短く確認)
2. 進行中の OpenSpec change と slot の作業範囲を翔太郎くんから確認できる状態
3. メインリポジトリ (`~/Desktop/high-q-volleyball`) の状態を `git status` で把握できる状態

## 並列開発の前提ルール (必ず案内する)

### 1. master を 2 箇所で握らない

`git worktree` は同一ブランチを 2 箇所で checkout できない。メイン作業ディレクトリも常に feature ブランチに居る運用にする。

- メイン側が master clean の場合: そのままで OK
- メイン側が master + 未コミット変更ありの場合: 先に feature ブランチへ切替 / commit / stash のいずれか
- メイン側が既に feature ブランチに居る場合: 何もせず進めてよい

最新を取り込みたい時は `git fetch origin && git merge origin/master` (rebase ではなく merge)。

### 2. ポート規約

| 作業場所 | admin | reservation | lp |
|---|---|---|---|
| メイン (`high-q-volleyball`) | 5173 | 5174 | 5175 |
| slot A | 5273 | 5274 | 5275 |
| slot B | 5373 | 5374 | 5375 |

各アプリの `vite.config.ts` はメインの値と `strictPort` を持つ。slot では 3 アプリとも起動時の `--port` で slot の値に上書きする（付け忘れるとメインのポートとぶつかり使用中エラーで止まる）。setup-worktree.sh が `--port` 付きの起動コマンドを案内に含める。

### 3. dev Supabase は 1 個しかない (重要)

- **migration を含む change を 2 並列で走らせない**。スキーマ衝突する
- 進行中 change の `tasks.md` を grep して `supabase/migrations/` を触るタスクが残っていないか確認
- 新しい slot の作業でも migration が必要な場合は、片方の change 完了 + dev DB push 後に着手する

### 4. OpenSpec 衝突回避

- **同名 change ディレクトリは作らない** (`openspec/changes/` 配下のディレクトリ名が同一だと Git で衝突必至)
- **同一 capability の spec を 2 並列で編集しない** (spec deltas の整合が崩れる)
- 進行中 change の `proposal.md` の Capabilities セクションを確認
- slot で進める change が **メインに未追跡のまま置かれていたら、コピーではなく slot へ移動 (`mv`) する**。重複させない

## 実行手順

### Step 1: 進行中作業の確認

```bash
git -C ~/Desktop/high-q-volleyball status --short
ls ~/Desktop/high-q-volleyball/openspec/changes/ | grep -v archive
git worktree list
```

進行中の change と、各 slot が今どのブランチに居るかを翔太郎くんに提示する。

### Step 2: 衝突可能性チェック

進行中 change と slot の作業範囲を比べる:

- migration の有無 (両方が migration を含むなら 2 並列禁止)
- 編集 capability の重複 (同一 capability ならどちらか先送り)

衝突があれば翔太郎くんに是非を確認し、回避策 (順序入れ替え / capability 分割) を提案する。

### Step 3: slot の状態確認

```bash
git -C ~/Desktop/high-q-volleyball-slot-<a|b> status --short   # slot がある場合
```

- slot に未コミット変更・未追跡ファイルがあると、切り替えはスクリプトが止める。前の Issue の作業が残っていないか、先に翔太郎くんに確認する
- メインが master + dirty なら、setup-worktree.sh が `--force-main` 無しでブロックする

### Step 4: setup-worktree.sh 実行

```bash
cd ~/Desktop/high-q-volleyball
scripts/dev/setup-worktree.sh <a|b> <issue番号> <slug> [--type=feature|fix|chore] [--open-vscode]
```

例:

```bash
scripts/dev/setup-worktree.sh a 329 add-foo --open-vscode   # slot A を作成 or #329 へ切り替え
scripts/dev/setup-worktree.sh b 330 fix-bar --type=fix
```

- slot が無ければ作成、あれば slot 内で切り替え、同じブランチ上なら設定のやり直し
- 切り替え前のブランチがマージ済みなら自動で削除される (未マージなら残る)
- slot の VS Code ウィンドウがまだ開いていなければ `--open-vscode` を付ける
- 未追跡の change をメインから移す場合は、setup の後に `mv` する

### Step 5: 別 Claude セッションの案内

スクリプトの出力 (slot パス / 起動コマンド / URL / リンクの結果) をそのまま翔太郎くんに見せ、次の操作を案内:

1. slot のウィンドウ (`slot A` / `slot B`) のターミナルを開く
2. `claude` を起動 (同じ slot で既に起動中のセッションがあれば使い回してよい)
3. そのセッションで該当 Issue / OpenSpec change を進める

## エラー時の対応

- 「必要なコマンドが見つかりません」: PATH に pnpm が無い。`export PATH="$HOME/.nodebrew/current/bin:$PATH"` を付けて再実行
- 「未コミットの変更 / 未追跡のファイル」: 一覧を翔太郎くんに見せ、commit / 移動 / 削除を確認
- 「別の作業場所で使用中」: 表示された作業場所 (メイン or もう一方の slot) でそのブランチが checkout されている
- slot を丸ごと片付けたい時だけ: `scripts/dev/teardown-worktree.sh <a|b>` (未マージなら `--force` の是非を確認)

## 完了報告テンプレート

```
✅ slot <A|B> の準備ができました、翔太郎くん。

slot:            ~/Desktop/high-q-volleyball-slot-<a|b>
branch:          <type>/<issue>-<slug>
前のブランチ:    <削除しました (マージ済み) | 残しています (未マージ) | なし>
admin URL:       http://localhost:<port>
reservation URL: http://localhost:<port>

slot <A|B> のウィンドウのターミナルで `claude` を起動すれば始められます。
```

## 関連

- スクリプト本体: `scripts/dev/setup-worktree.sh` / `scripts/dev/teardown-worktree.sh`
- 全体ガイド: `docs/03-アーキテクチャ/07-並列開発ガイド.md`
- 動作確認案内 Skill: `verify-locally`
