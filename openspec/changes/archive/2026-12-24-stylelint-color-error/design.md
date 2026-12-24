## Context

- stylelint は #180 系の change「mechanize-rule-violation-detection」で入った。既存コードの違反が多いと見込んで、生の hex（`color-no-hex`）と色名（`color-named`）を warning で始め、error への昇格はこの Issue（#311）に回した。
- 2026-12-18 時点で admin / 予約サイトの違反は 0 件。CI では lint ジョブが `pnpm -r --if-present stylelint` を実行していて、error があれば終了コードが 0 以外になり、ジョブが失敗する。そのため `ci.yml` を変える必要はない。
- 設定はリポジトリ直下の `.stylelintrc.cjs` 1 つ。各アプリの `stylelint` script は `src/**/*.vue` だけを対象にしている。
- Propose 時に一時ファイルで確かめた結果:
  - `.vue` の `<style>` にある生の hex / 色名は warning として報告される
  - `.css` は設定全体の `customSyntax: postcss-html`（Vue 用の読み方）で解析されるため、生の hex を書いても**何も報告されない**
  - `.css` を通常の CSS として読ませると、`style.css` の `@tailwind` が `at-rule-no-unknown` に引っかかってエラーになる
- 変更は設定とドキュメント・仕様だけ。アプリのコード・DB・UI には触れない。

## Goals / Non-Goals

**Goals:**
- `.vue` の `<style>` と `src/**/*.css` で、生の hex / 色名を error にする
- 全体スタイル（`style.css`）を、正しい読み方で検査対象にする
- 機械検知表（規約 / CLAUDE.md / project.md）と仕様を実態に合わせる

**Non-Goals:**
- `rgba(...)` などの色関数・SVG 属性の色・生の px の検知（proposal の「決めておきたいこと」。出荷後に別 Issue）
- LP（`apps/lp/**`）と `packages/**` の検査（`ignoreFiles` はそのまま）
- `ci.yml` の変更

## Decisions

### D1. 2 つのルールの severity 指定を外して error にする

`color-no-hex` / `color-named` から `{ severity: "warning" }` を外す。stylelint は既定が error なので、これで error になる。

- 代替案: `{ severity: "error" }` と明示的に書く → 既定値を書くだけで情報が増えない。設定ファイル冒頭のコメントで「error で止める」意図を説明すれば足りる

### D2. Vue 用の読み方は `.vue` だけに当てる（`overrides` で分ける）

設定全体の `customSyntax: postcss-html` を外し、`overrides` で `**/*.vue` にだけ当てる。`.css` は stylelint 標準の CSS の読み方で解析する。各アプリの `stylelint` script は `src/**/*.{vue,css}` に広げる。

- 代替案: `style.css` を対象外のままにする → アプリ全体の背景色・文字色を決める場所が無防備になる。却下
- 代替案: `.css` 用に別の設定ファイルを作る → 設定の正が 2 つに割れる。却下

### D3. Tailwind の命令だけを `at-rule-no-unknown` の許可リストに入れる

`at-rule-no-unknown` の `ignoreAtRules` に Tailwind 3 の命令（`tailwind` / `apply` / `layer` / `config` / `screen`）を入れる。ルールそのものは無効にしない。

- 代替案: `at-rule-no-unknown` を null にする → 綴り間違い（`@mdia` など）も見逃すようになる。却下
- `.vue` は今の設定で既に通っていて、`@apply` などを使っても挙動は変わらない（許可が増えるだけ）

### D4. 仕様は stylelint の要件を「REMOVED + ADDED」で書き直す

`static-rule-enforcement` の既存要件は、見出し自体が「生 px / 生 hex を warning にする」。見出しを変えずに中身だけ error にすると矛盾するため、MODIFIED ではなく、旧要件を REMOVED にして新しい見出しで ADDED する。新しい要件には、実際に検知しているもの（hex / 色名・`.vue` と `.css`）だけを書き、検知しないもの（色関数・SVG 属性・px）を明記する。

`github-actions-ci` の「static-checks ジョブが構造ルール検査を CI で並列実行する」は、実際には static-checks で動いていない stylelint を外す。見出しは変わらないので MODIFIED を使う。stylelint が lint ジョブで動くことは、`static-rule-enforcement` の新しい要件に書く。

## Risks / Trade-offs

- [他の PR が、この change のマージ前に生の hex を入れる] → マージ後、その PR の CI が落ちる。それ自体がこの change の狙いで、`var(--hq-*)` に置き換えれば直る
- [`customSyntax` を `overrides` に移したことで `.vue` の解析が変わる] → `.vue` の検査結果（0 件）が変わらないことと、一時ファイルで `.vue` の違反が error になることを、両方確かめる
- [SVG 属性や `rgba(...)` の生の色は引き続き素通り] → 仕様に「検知しない」と明記し、別 Issue で扱う

## Migration Plan

- マージするだけで反映される。DB・環境変数・デプロイ設定の変更はない
- 戻す場合は PR を revert する
