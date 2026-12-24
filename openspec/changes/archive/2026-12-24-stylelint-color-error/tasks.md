## 1. 検知できることを先に確かめる（赤を確認）

- [x] 1.1 一時ファイル（`apps/admin/src/ZzProbe.vue`：`<style>` に `color: red; background: #123456;`／`apps/admin/src/zz-probe.css`：`.x { color: #fff; }`）を置き、`pnpm --filter @high-q/admin stylelint` を実行して、今は `.vue` が warning のみ・`.css` が何も報告されない・終了コード 0 であることを記録する（一時ファイルは残したまま 2 へ進む）

## 2. 設定の変更

- [x] 2.1 `.stylelintrc.cjs` の `color-no-hex` / `color-named` から `{ severity: "warning" }` を外し、error にする（D1）
- [x] 2.2 同ファイルの最上位の `customSyntax: "postcss-html"` を外し、`overrides: [{ files: ["**/*.vue"], customSyntax: "postcss-html" }]` に移す（D2）
- [x] 2.3 同ファイルに `"at-rule-no-unknown": [true, { ignoreAtRules: ["tailwind", "apply", "layer", "config", "screen"] }]` を追加する（D3）
- [x] 2.4 同ファイル冒頭のコメントを「warning で始め、error 昇格は別 Issue」から、error で止める現状と検知しないもの（色関数・SVG 属性・px）の説明に書き直す
- [x] 2.5 `apps/admin/package.json` と `apps/reservation/package.json` の `stylelint` script を `pnpm exec stylelint "src/**/*.{vue,css}"` に変える
- [x] 2.6 1.1 の一時ファイルで再実行し、`.vue` の 2 件と `.css` の 1 件がすべて error として報告され、終了コードが 0 以外になることを確認する。確認後、一時ファイルを削除する
- [x] 2.7 `pnpm -r --if-present stylelint` が error・warning なしで通ることを確認する（`style.css` を含む）

## 3. ドキュメント

- [x] 3.1 `docs/03-アーキテクチャ/04-開発・コーディング規約.md` の機械検知表で stylelint の severity を error にし、対象に `.css` を含むことを書く
- [x] 3.2 `CLAUDE.md`（Pillar 2 の機械検知表）の stylelint 行を error にする
- [x] 3.3 `openspec/project.md` の「`stylelint` で生 hex / 名前付きカラーを warning」を error に直す
- [x] 3.4 `warning` で stylelint を説明している箇所が他に残っていないか、`docs` / `openspec/specs` / `CLAUDE.md` を grep で確認する（archive 配下は対象外）

## 4. 最終確認

- [x] 4.1 `pnpm -r lint` と `pnpm -r --if-present stylelint` が通ることを確認する
- [x] 4.2 翔太郎くんに、ローカルで `pnpm -r --if-present stylelint` を実行して通ることと、手元の `.vue` に `color: #fff` を書くとエディタで赤線・CLI でエラーになることを確かめる手順を案内し、OK をもらう
- [x] 4.3 OK をもらったら PR を作成する（本文に Issue #311 を紐付け、CI の lint ジョブが緑になるまで見届ける）
- [x] 4.4 proposal の「決めておきたいこと」で推奨どおりに決まった場合、`/create-issue` で別 Issue #412（`rgba(...)` 7 箇所・SVG の `stroke="#fff"` 2 箇所・生の px の扱い）を起票する
