## 1. 依存の更新

- [x] 1.1 ルート `package.json` の `pnpm.overrides` の `js-yaml` を `">=4.3.3 <5"` へ下限のみ引き上げる（4.3.3 より新しい advisory が出ていれば、その firstPatched を下限にする）
- [x] 1.2 ルート devDependencies の `@typescript-eslint/eslint-plugin` / `@typescript-eslint/parser` を `^8.79.0` へ揃えて更新する（8 系の最新がこれより新しければ最新へ）
- [x] 1.3 `pnpm update -r js-beautify` で孫依存の js-beautify を 2.1.0 以上（2 系）へ進める。ロックファイルが動かなければ、`pnpm.overrides` に `"js-beautify": ">=2.1.0 <3"` を追加する
- [x] 1.4 `pnpm install` 後、`pnpm why -r` で次を確認する: js-yaml は 4.3.3 以上のみ / minimatch 11 系はすべて 11.0.25 以上 / glob 13 系と minimatch 10 系がどこからも解決されていない / js-beautify は 2.1.0 以上。minimatch 11 系に 11.0.25 未満が残れば `pnpm.overrides` に `"minimatch@11": ">=11.0.25 <12"` を追加して再確認する
- [x] 1.5 `pnpm audit` で、残る advisory が受容中リスク一覧の domutils / minimatch 9 系（vue-tsc 経由）/ parse5 だけであることを確認する。想定外のものが残ったら作業を止めて報告する
- [x] 1.6 `git diff --stat` で変更が `package.json` と `pnpm-lock.yaml` のみであることを確認し、1 コミットにする

## 2. 検証

- [x] 2.1 `pnpm -r test` が全件 passed であることを確認する（ルート直の `pnpm exec vitest run` は使わない）。スナップショットに差が出たら機械的に更新せず、差分の中身を確かめて報告する
- [x] 2.2 `pnpm lint` / `pnpm stylelint` / `pnpm typecheck` / `pnpm build` が緑であることを確認する。新しい Lint 指摘が出たら内容を確かめ、直すか報告する

## 3. ドキュメント・アラート

- [x] 3.1 `docs/03-アーキテクチャ/03-インフラ・CICD構成.md` の受容中リスク一覧から「glob 13 系」「minimatch 10 系」の行を外し、一覧の時点の日付を更新する（minimatch 9 系・domutils・parse5 の行は変えない）
  - （Apply 中に追加）同じ節の対処の手順に、spec に足した要件（受容中リスクと同じ経路に新しいアラートが出たら、見直しのきっかけが来ていないか先に確かめる）を 1 行追記した
- [x] 3.2 ドキュメントの変更を 1 コミットにする（openspec の stage は対象パスを明示する）
- [x] 3.3 セキュリティレビューの判定: 依存の更新とドキュメントだけのため対象外（`docs/03-アーキテクチャ/05-開発ワークフロー.md`「[4.5]」の対象外の例）。PR 本文に理由とあわせて記録する
- [x] 3.4 ローカル動作確認を案内する（verify-locally Skill）: slot B のポートで admin / reservation / lp の `pnpm dev` が起動し、トップ画面が表示されること・コンソールにエラーがないこと。翔太郎くんの OK を待つ

## 4. PR・後始末

- [x] 4.1 PR を作成し、`gh pr checks --watch` で CI の必須チェック 9 件（e2e を含む）の緑を確認する。Test Plan は「マージ前（CI 緑・ローカル確認）」と「マージ後（アラート 4 件の自動解消・dismiss コメントの更新）」の 2 段で書く
- [ ] 4.2 マージ後、Dependabot のアラート #294 / #295 / #296 / #297 が fixed になり、open アラートが 0 件であることを確認する。想定外のアラートが残っていたら dismiss せずに報告する
- [ ] 4.3 dismiss 済みのアラート #247 / #261（minimatch、`tolerable_risk`）を、「js-beautify 経由の経路は #431 で解消し、残るのは vue-tsc 2 系経由のみ」と追記したコメントで dismiss し直す（理由は `tolerable_risk` のまま）
