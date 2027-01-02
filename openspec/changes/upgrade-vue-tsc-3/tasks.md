## 1. 依存の更新

- [x] 1.1 `apps/admin` / `apps/reservation` / `apps/lp` / `packages/ui` の `package.json` の `devDependencies` にある `vue-tsc` を `^2.1.10` → `^3.4.6` に揃える（3 系にこれより新しい版が出ていれば最新へ）
- [x] 1.2 `pnpm install` 後、`pnpm why -r vue-tsc` で 4 パッケージすべてが同じ 3 系の版に解決され、2 系が残っていないことを確認する
- [x] 1.3 `pnpm why -r minimatch` で 9 系がどこからも解決されていないこと（残るのは 3.1.5 と 11 系だけ）を確認する
- [x] 1.4 `pnpm audit` で、残る advisory が受容中リスク一覧の domutils / parse5 だけであることを確認する。想定外のものが残ったら作業を止めて報告する
- [x] 1.5 `git diff --stat` で変更が 4 つの `package.json` と `pnpm-lock.yaml` のみであることを確認し、1 コミットにする

## 2. 検証

- [x] 2.1 `pnpm -r typecheck` が全パッケージで成功することを確認する。新しい型エラーが出たらコードの側で直す（`tsconfig` の緩和・`@ts-expect-error` での抑止はしない）。直した場合はコード修正を別コミットにする
- [x] 2.2 型チェックが効いていることを確かめる: `packages/ui` と `apps/admin` の `.vue` ファイルに一時的に型エラー（`<script setup>` の型不一致と、テンプレートで存在しないプロパティの参照の 2 種類）を入れて `typecheck` が失敗することを確認し、元に戻す（コミットしない）
- [x] 2.3 `pnpm -r test` が全件 passed であることを確認する（ルート直の `pnpm exec vitest run` は使わない）
- [x] 2.4 `pnpm lint` / `pnpm stylelint` / `pnpm build` が緑であることを確認する
- [x] 2.5 上のどれかで vue-tsc 3.4.6 由来の不具合（型チェックのクラッシュや不安定な結果）が出た場合は、design.md D1 のとおり `~3.4.4` に切り替えて 1.2〜2.4 をやり直す
  - （Apply 結果）3.4.6 で不具合は出なかったため切り替えは不要だった

## 3. ドキュメント・spec・アラート

- [x] 3.1 `docs/03-アーキテクチャ/03-インフラ・CICD構成.md` の受容中リスク一覧から「minimatch 9 系」の行を外し、一覧の時点の日付を更新する（domutils / parse5 の行は変えない）
- [x] 3.2 同じ節の対処の手順に、spec に足した要件（見直しのきっかけに挙げた親のメジャー更新は Issue で行い、dismiss 済みアラートはマージ後に open へ戻して fixed を確かめる）を 1 行追記する
- [x] 3.3 ドキュメントの変更を 1 コミットにする（openspec の stage は対象パスを明示する）
- [ ] 3.4 セキュリティレビューの判定: 依存の更新とドキュメントだけのため対象外（`docs/03-アーキテクチャ/05-開発ワークフロー.md`「[4.5]」の対象外の例）。PR 本文に理由とあわせて記録する
- [ ] 3.5 ローカル動作確認を案内する（verify-locally Skill）: slot B のポートで admin / reservation / lp の `pnpm dev` が起動し、トップ画面が表示されること・コンソールにエラーがないこと。翔太郎くんの OK を待つ

## 4. PR・後始末

- [ ] 4.1 PR を作成し、`gh pr checks --watch` で CI の必須チェック（e2e を含む）の緑を確認する。Test Plan は「マージ前（CI 緑・ローカル確認）」と「マージ後（アラート #247 / #261 の fixed 化）」の 2 段で書く
- [ ] 4.2 マージ後、dismiss 済みのアラート #247 / #261 を open に戻し、Dependabot の再スキャンで fixed に閉じることを確認する。fixed にならなければ dismiss し直さず、master で `pnpm why -r minimatch` を取り直して報告する
- [ ] 4.3 open のアラートが 0 件であることを確認する。想定外のアラートが残っていたら dismiss せずに報告する
