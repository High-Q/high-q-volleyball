## 1. 開発サーバー設定

- [x] 1.1 `apps/lp/vite.config.ts` の `server.port` を `5173` → `5175` に変更する（`strictPort: true` は維持）。直上のコメントを「メインの規約ポート 5175 を既定値にし、slot は `--port` で上書きする」旨に書き換える
- [x] 1.2 `apps/admin/vite.config.ts` に `server: { port: 5173, strictPort: true }` を追加し、同じ趣旨のコメントを付ける
- [x] 1.3 `apps/reservation/vite.config.ts` の値は変えず、コメントの「LP dev は 5173 (Vite デフォルト)」を規約（lp 5175 / admin 5173）に合わせて直す

## 2. ガイド・Skill・docs・コメントの整合

- [x] 2.1 `docs/03-アーキテクチャ/07-並列開発ガイド.md` §4 冒頭 / §4.1 を design D3 のとおり直す（「vite.config.ts は触らず」→ 設定はメインの値・slot は `--port` で上書き / 「lp は無指定だと 5173 を奪う」を削除 / メインは `--port` 省略可と明記 / 誤った参照 §9.3 を §9.5 に）
- [x] 2.2 同ガイド §4.2 の「自動採番された 5175」の例と、§9.5「ポートが衝突する」の確認観点を、ずれ禁止の前提に合わせて書き換える
- [x] 2.3 `.claude/skills/start-parallel-dev/SKILL.md` のポート規約の一文をガイドと同じ言い方に直す
- [x] 2.4 `.claude/skills/verify-locally/SKILL.md` Step 3 の古い計算式（wt-K / `5173+100*idx`）を、作業場所名（メイン / `-slot-a` / `-slot-b`）から固定ポート表を引く手順に置き換える
- [x] 2.5 `docs/03-アーキテクチャ/03-インフラ・CICD構成.md` の `pnpm dev:lp` の URL 例を `http://localhost:5175` に直す
- [x] 2.6 `apps/admin/src/shared/lib/externalLinks.ts` の `VITE_LP_ORIGIN` の例を `http://localhost:5175` に直す
- [x] 2.7 リポジトリ全体を `517[3-5]` / `vite.config.ts は触らず` / `--port` で grep し直し、規約と矛盾する記述が残っていないことを確認する（archive・テストのダミー origin は対象外）

## 3. 動作確認

- [x] 3.1 メイン相当の確認: 5173 / 5175 が空いていることを `lsof` で確かめたうえで、`pnpm dev:lp`（`--port` 無し）と `pnpm --filter @high-q/admin dev`（`--port` 無し）を同時に起動し、lp=5175 / admin=5173 で両方立ち上がることを確認する
- [x] 3.2 ずれ禁止の確認: 3.1 の起動中にもう 1 つ `pnpm dev:lp` を起動し、別ポートへ移らずエラーで止まることを確認する
- [x] 3.3 slot の確認: `pnpm --filter @high-q/lp dev --port 5375` が 5375 で起動することを確認する
- [x] 3.4 `pnpm build:lp` と admin の型チェック / lint が通ることを確認する（設定ファイルの変更のみのため、テストは `pnpm -r test` を 1 回）
- [ ] 3.5 結果を翔太郎くんに報告し、ローカル確認の OK をもらう。Issue #355 に完了条件の読み替え（メインは `--port` 無し / slot は `--port` 付き）をコメントする文面を用意する（投稿は OK 後）
