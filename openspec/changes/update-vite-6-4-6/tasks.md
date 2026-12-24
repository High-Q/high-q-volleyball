## 1. 依存更新

- [ ] 1.1 `pnpm -r up vite@^6.4.6` を実行し、`apps/admin` / `apps/reservation` / `apps/lp` / `packages/ui` の `package.json` の vite 宣言を `^6.4.6` に揃え、`pnpm-lock.yaml` を再生成する（ルートの `pnpm.overrides` には追加しない）
- [ ] 1.2 `pnpm why vite -r` で vite が 6.4.6 以上の単一系統（6 系）に揃い、6.4.5 以下が解決木に残っていないことを確認する（vitest 経由の解決も含む）
- [ ] 1.3 `git diff --stat` で変更が上記 4 つの `package.json` と `pnpm-lock.yaml` のみであることを確認し、1 コミットにする

## 2. 検証

- [ ] 2.1 `pnpm -r test` が全件 passed であることを確認する
- [ ] 2.2 `pnpm build`（lp / admin / reservation / `@high-q/ui` を含む全パッケージ）が成功することを確認する
- [ ] 2.3 `pnpm typecheck` / `pnpm lint` / `pnpm stylelint` が緑であることを確認する
- [ ] 2.4 ローカル動作確認を案内する（verify-locally Skill）: slot B のポートで admin / reservation / lp の `pnpm dev` が起動し、トップ画面が表示されること・コンソールにエラーがないこと。翔太郎くんの OK を待つ

## 3. PR・後始末

- [ ] 3.1 PR を作成し、`gh pr checks --watch` で CI 全ジョブ（e2e を含む）の緑を確認する。Test Plan は「マージ前（CI 緑・ローカル確認）」と「マージ後（Dependabot アラート #283 が closed）」の 2 段で書く
- [ ] 3.2 追い越し済みの Dependabot PR #356（vite 6.4.3）/ #337（vitest 3.2.6）を、理由コメント付きでクローズする。#324（@vitejs/plugin-vue 6 系）は追い越していないためクローズしない
- [ ] 3.3 マージ後、Dependabot の vite アラート（#283）が closed になったことを確認する
