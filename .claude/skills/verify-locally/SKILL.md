---
name: verify-locally
description: 実装完了時の動作確認案内テンプレを機械生成する。dev サーバーはレムが起動・疎通確認まで済ませ、router.ts / pages を Read して URL を確定し、主要シナリオ・4 状態 (Loading/Empty/Error/Success) + a11y + モバイル + 権限の探索的試験観点をまとめて翔太郎くんに渡す。記憶や推測で画面パスを出さない。
metadata:
  author: high-q-volleyball
  version: "1.2"
---

# verify-locally — 動作確認案内テンプレ生成

## いつ使うか

- 翔太郎くんから「動作確認案内して」「ローカルで試したい」等の意図が示されたとき
- OpenSpec Apply 完了時 / PR 完成時の動作確認案内ステップ
- UI 変更を含むタスク完了時の自発的確認案内

**起動前に必ず本 Skill のチェックリストを通す。** memory の `feedback_verify_screens_before_guiding` (動作確認案内前に画面実装を確認) を機械化したもの。

## 起動条件チェック

1. 影響アプリ (admin / reservation / lp) が特定できる
2. 影響画面のパスが `router.ts` または `pages/` で確認できる状態
3. 現在の worktree が何番か (= ポート番号が何か) 把握できる状態

## 必須遵守ルール

- **URL は必ず実コードを Read してから案内する**。記憶や推測で「`/members` だと思います」と書かない
- **4 状態 (Loading / Empty / Error / Success) を必ず含める**。CLAUDE.md Pillar 3 の UI 品質基準
- **a11y / モバイル / 権限を必ず含める**。これらは UI 機能テストで漏れがち
- **ポートは現在の作業場所のものを使う**。メイン (5173/5174/5175)・slot A (5273/5274/5275)・slot B (5373/5374/5375) を取り違えない
- **dev サーバーの起動はレムがやる**。翔太郎くんに `pnpm ... dev` を打たせない。翔太郎くんに頼むのは、人間にしかできない操作 (ブラウザでの確認・`dev-login` の実行・MFA 入力) だけ
- **`dev-login` はレムが実行しない**。dev の Secret key を環境変数で渡す必要があり、レムはその値を持たない (CLAUDE.md セキュリティルール)。翔太郎くん自身のターミナルで実行してもらう。`!` プレフィックスでの実行も案内しない (キーを含むコマンドが会話に残るため)

## 実行手順

### Step 0: セキュリティレビューの確認

案内の前に、ブランチの差分が `/security-review` の対象かどうかを判定する。判定基準は `docs/03-アーキテクチャ/05-開発ワークフロー.md`「[4.5] セキュリティレビュー」を正とする (ここには重複して書かない)。

- 対象 → `/security-review` を回し終え、指摘の処置 (本物は修正・誤検知は理由を控える) まで済んでいることを確かめてから Step 1 へ。まだなら先に回す
- 対象外 → 理由を控えて Step 1 へ (PR 本文の「セキュリティレビュー」節に書く)

### Step 1: 影響アプリと画面の特定

実装した tasks.md / diff から影響アプリと画面を特定:

```bash
git diff origin/master --name-only | grep -E '^apps/(admin|reservation|lp)/'
```

### Step 2: router.ts / pages を Read して URL 確定

対象アプリの router を Read:

- admin: `apps/admin/src/app/router.ts`
- reservation: `apps/reservation/src/app/router.ts`
- lp: `apps/lp/src/app/router/index.ts` 等 (アプリ構造に合わせて)

**path 文字列を実物から取得**してから URL を組み立てる。

### Step 3: 現在の作業場所のポート特定

```bash
basename "$(git rev-parse --show-toplevel)"
# high-q-volleyball        → メイン:  admin 5173 / reservation 5174 / lp 5175 (--port 省略可)
# high-q-volleyball-slot-a → slot A:  admin 5273 / reservation 5274 / lp 5275
# high-q-volleyball-slot-b → slot B:  admin 5373 / reservation 5374 / lp 5375
```

ポートは作業場所名から固定表で引く (worktree の数から計算しない)。slot では起動コマンドに必ず `--port` を付ける。

詳細は `docs/03-アーキテクチャ/07-並列開発ガイド.md` のポート規約を参照。

### Step 4: dev サーバーをレムが起動する

案内を出す前に、対象アプリの dev サーバーを起動して疎通まで確認する。

1. **ポートの使用状況を確かめる**

   ```bash
   lsof -nP -iTCP:<port> -sTCP:LISTEN
   ```

   - 空いている → 2 へ
   - 使用中で、プロセスの作業ディレクトリ (`lsof -a -p <PID> -d cwd -Fn`) が**この作業場所の同じアプリ** → 起動済みとみなして再利用する (Vite は変更をその場で反映する)。重ねて起動しない
   - 使用中で、**別の作業場所や別のアプリ** → 勝手に kill しない。何が動いているかを翔太郎くんに報告して止める

2. **バックグラウンドで起動する** (Bash の `run_in_background: true`)

   ```bash
   pnpm --filter @high-q/<app> dev --port <port> --strictPort
   ```

   `--strictPort` を必ず付ける。ポートがずれると `dev-login` の redirect_to (登録済みポートのみ許可) と食い違うため、ずれるくらいなら失敗させる。

3. **疎通を確認する**

   ```bash
   curl -s -o /dev/null -w "%{http_code}\n" http://localhost:<port>/<確認する path>
   ```

   200 を確認してから案内に進む。起動に失敗したら、出力ログを読んで原因を報告する (`.env.local` のリンク切れの疑いなど。`.env*` の中身は読まない)。

4. **後片付け**: レムが起動したサーバーは、翔太郎くんの確認 OK が出た後 (または確認を中断したとき) に停止する。もともと動いていて再利用したサーバーは止めない

### Step 5: 出力テンプレで案内

```
■ dev サーバー (レムが起動済み)
  <app>: http://localhost:<port> (疎通確認済み / 既存サーバーを再利用)

■ 翔太郎くんにお願いする操作 (ログインが必要な場合のみ)
  ご自身のターミナルで:
  node scripts/dev/dev-login.mjs --app <admin|reservation> --port <port>
  → 出たリンクをブラウザで開く (admin は続けて MFA 6 桁)

■ アクセス先
  http://localhost:<port>/<router で確認した path>

■ 主要シナリオ (ハッピーパス)
  1. <ログイン状態 → 該当画面遷移 → 主要操作 → 完了状態>
  2. <最低 1 件のドメイン代表ケース>

■ 探索的試験の観点
  ▼ 4 状態
  - Loading: 通信遅延 (Chrome DevTools Network: Slow 3G) で表示崩れないか
  - Empty:   データ 0 件で空状態メッセージが出るか
  - Error:   通信遮断 (Offline) で Toast / Error UI が出て復帰可能か
  - Success: 正常系の完了表示

  ▼ a11y
  - Tab キーで操作可能か (focus order が論理的か)
  - focus ring が見えるか
  - aria-label / role が適切か (スクリーンリーダーで読み上げ可能か)

  ▼ モバイル
  - DevTools iPhone 13 表示で破綻しないか
  - タップ領域が 44x44px 以上か
  - 横スクロール発生していないか

  ▼ 権限
  - 別ロール (ログアウト / member / admin) で見えてはいけない物が見えないか
  - URL 直叩きでアクセスガードが効くか
```

## 探索的観点の取捨選択

- **画面が無いタスク (CI / docs / インフラ)** の場合は本 Skill は起動しない。代わりに CI 緑 / docs 反映確認のみ案内。ただし Step 0 のセキュリティレビューの判定は CLAUDE.md に従って行う (Edge Function だけ・migration だけの変更こそ対象になりやすい)
- **新規 page**: 上記テンプレ全項目
- **既存 page の微修正**: 主要シナリオを修正箇所に絞り、4 状態のうち変更が影響する状態のみ
- **権限が無いコンポーネント単位の変更**: 「権限」観点は省略可

## 完了報告テンプレート

```
動作確認手順をお渡しします、翔太郎くん。

[上記出力テンプレを埋めたもの]

確認後、問題なければ ship に進みます。違和感があれば指摘してください。
(レムが起動したサーバーは、OK をもらったら止めます)
```

## 関連

- 並列開発全体ガイド: `docs/03-アーキテクチャ/07-並列開発ガイド.md`
- 開発開始 Skill: `start-parallel-dev`
- UI 品質基準: `CLAUDE.md` Pillar 3 / `docs/05-インターフェース/01-UI設計方針.md`
