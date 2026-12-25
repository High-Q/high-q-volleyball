## 1. オーバーライド（同じメジャー内で直せる孫依存）

- [ ] 1.1 ルート `package.json` の `pnpm.overrides` に `"cross-spawn": ">=7.1.1 <8"` を追加する（下限 = 3 件の advisory の firstPatched の最大 7.1.1）
- [ ] 1.2 `pnpm.overrides` の `postcss-selector-parser@6` を `">=6.1.6 <7"`、`postcss-selector-parser@7` を `">=7.1.8 <8"` へ下限のみ引き上げる（セレクタ・上限は変えない）

## 2. 親パッケージの更新

- [ ] 2.1 ルート devDependencies の `supabase` を `^2.122.1`（2 系の最新）へ更新する。3 系へは上げない
- [ ] 2.2 `pnpm why -r tar` で tar がどの経路からも解決されていないことを確認したうえで、`pnpm.overrides` から `tar` を削除する（残っていたら削除しない）
- [ ] 2.3 `packages/court-crawler` の `node-html-parser` を `^9.0.23` へ更新する
- [ ] 2.4 `apps/admin` / `apps/reservation` / `apps/lp` / `packages/ui` の `@vue/test-utils` を `^2.6.0` へ揃えて更新する
- [ ] 2.5 ルート devDependencies の `@typescript-eslint/eslint-plugin` / `@typescript-eslint/parser` を `^8.77.0` へ揃えて更新する
- [ ] 2.6 `pnpm install` 後、`pnpm why -r` で 7 パッケージを確認する: cross-spawn ≥7.1.1 / postcss-selector-parser ≥6.1.6・≥7.1.8 / tar なし / css-what ≥8.1.0 のみ / glob の 9 系以上は ≥13.0.7 のみ / domutils の 3 系は stylelint 用 HTML 構文パーサ経由のみ / minimatch の 7〜11.0.7 は vue-tsc 2 系・editorconfig 経由のみ。想定と違う経路が残ったら作業を止めて報告する
- [ ] 2.7 `git diff --stat` で変更が `package.json` 群と `pnpm-lock.yaml` のみであることを確認し、1 コミットにする

## 3. 検証

- [ ] 3.1 `pnpm -r test` が全件 passed であることを確認する（江東区クローラーの parse テスト 3 種を含む）
- [ ] 3.2 `pnpm --filter @high-q/court-crawler exec tsx` で `node-html-parser` を取り込み、小さな HTML の parse とセレクタ検索が動くことを確認する（実行時と同じ tsx 経由）
- [ ] 3.3 `pnpm build` / `pnpm typecheck` / `pnpm lint` / `pnpm stylelint` が緑であることを確認する
- [ ] 3.4 Supabase CLI を dev で確認する: `supabase/.temp/project-ref` が dev（ydkejnlivlzypizrmhwh）であることを確認したうえで、`pnpm exec supabase --version` / `pnpm exec supabase migration list --linked` / `pnpm exec supabase db push --dry-run` / `pnpm exec supabase db dump --linked -f <一時ファイル>`（スキーマのみ）が成功することを確認する。一時ファイルはコミットしない
- [ ] 3.5 ローカル動作確認を案内する（verify-locally Skill）: slot B のポートで admin / reservation / lp の `pnpm dev` が起動し、トップ画面が表示されること・コンソールにエラーがないこと。翔太郎くんの OK を待つ

## 4. ドキュメント・spec

- [ ] 4.1 `docs/03-アーキテクチャ/03-インフラ・CICD構成.md` の Dependabot の節に「Dependabot アラートの扱い」（親更新 → 同一メジャー内オーバーライド → 経路評価して dismiss の順、dismiss 時の記録先）と、受容中リスク一覧（domutils: stylelint 用 HTML 構文パーサ経由 / minimatch: vue-tsc 2 系・editorconfig 経由、それぞれ判断理由と見直しのきっかけ）を追記する
- [ ] 4.2 ドキュメントの変更を 1 コミットにする（openspec の stage は対象パスを明示する）

## 5. PR・後始末

- [ ] 5.1 PR を作成し、`gh pr checks --watch` で CI 全ジョブ（e2e を含む）の緑を確認する。Test Plan は「マージ前（CI 緑・ローカル確認・Supabase CLI の dev 確認）」と「マージ後（アラート解消の確認・dismiss・クローラー定期実行・prd バックアップの成功）」の 2 段で書く
- [ ] 5.2 マージ後、Dependabot のオープンアラートを確認し、残っているのが domutils 3 件・minimatch 2 件だけであることを確認する。想定外のアラートが残っていたら dismiss せずに報告する
- [ ] 5.3 残った 5 件を `tolerable_risk` で dismiss する。コメントには残っている経路・外部入力が届かないと判断した理由・見直しのきっかけ・ドキュメントの記載場所を書く
- [ ] 5.4 マージ後、江東区クローラーの次回定期実行（court-crawler-koto）と、次回の prd バックアップ（backup-prd）が成功したことを Actions で確認する
