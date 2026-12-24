## REMOVED Requirements

### Requirement: HQ デザイントークンを経ない生の hex / 色名を stylelint で error にする
**Reason**: 色関数（`rgb()` / `rgba()` 等）も検知対象に加えるため、見出しを「生の色」に広げた新しい要件に置き換える（#412）
**Migration**: 「HQ デザイントークンを経ない生の色を stylelint で error にする」を参照。hex / 色名の検知内容はそのまま引き継ぐ

## ADDED Requirements

### Requirement: HQ デザイントークンを経ない生の色を stylelint で error にする

リポジトリには `stylelint` および Vue SFC 対応の syntax / config が dev dependency として install されていなければならない（SHALL）。`apps/admin` と `apps/reservation` の `src/` 配下の `.vue` ファイル内 `<style>` ブロックと `.css` ファイルは、生の hex カラー（`#fff` 等）、名前付きカラー（`red` 等）、または色関数（`rgb()` / `rgba()` / `hsl()` / `hsla()` / `hwb()` / `lab()` / `lch()` / `oklab()` / `oklch()` / `color()`）を使用したとき、stylelint が error を報告しなければならない（SHALL）。`var(--hq-*)` によるデザイントークン参照と、トークン同士を混ぜる `color-mix()` は許容する（SHALL）。

`.vue` は Vue SFC 用の syntax で、`.css` は標準の CSS syntax で解析しなければならない（SHALL）。`.css` で使う Tailwind の at-rule（`@tailwind` / `@apply` / `@layer` / `@config` / `@screen`）は未知の at-rule として報告してはならない（SHALL NOT）。

CI の `lint` ジョブは `pnpm -r --if-present stylelint` を実行し、stylelint が error を報告したとき job を fail させなければならない（SHALL）。

本ルールは、テンプレート内の属性に書かれた色（別要件で ESLint が検知する）と、生の px / rem 値を検知しない。px / rem を検知しない理由は、大半がテンプレートの Tailwind 任意値で stylelint から見えないこと、`<style>` 側の px は部品固有の寸法がほとんどで余白トークンに置き換えられないことによる。`apps/lp/**`（#310 完了まで）と `packages/**` は検査対象外とする。

#### Scenario: .vue の style ブロックに生 hex があると error
- **WHEN** `apps/admin/src/widgets/foo/Foo.vue` の `<style>` ブロックに `color: #123456` を含む
- **THEN** stylelint が `color-no-hex` の error を報告し、終了コードが 0 以外になる

#### Scenario: .vue の style ブロックに色名があると error
- **WHEN** `apps/reservation/src/widgets/foo/Foo.vue` の `<style>` ブロックに `color: red` を含む
- **THEN** stylelint が `color-named` の error を報告する

#### Scenario: .vue の style ブロックに色関数があると error
- **WHEN** `apps/admin/src/widgets/foo/Foo.vue` の `<style>` ブロックに `box-shadow: 0 1px 2px rgba(0, 0, 0, 0.15)` を含む
- **THEN** stylelint が `function-disallowed-list` の error を報告し、終了コードが 0 以外になる

#### Scenario: .css ファイルの生 hex も error
- **WHEN** `apps/admin/src/style.css` に `color: #fff` を含む
- **THEN** stylelint が `color-no-hex` の error を報告する

#### Scenario: var(--hq-*)、color-mix()、Tailwind の at-rule は許容
- **WHEN** `apps/admin/src/style.css` が `@tailwind base;` と `color: var(--hq-color-ink)` と `background: color-mix(in srgb, var(--hq-color-paper) 50%, transparent)` のみを含む
- **THEN** stylelint は error も warning も報告しない

#### Scenario: 生の px は報告されない
- **WHEN** `apps/admin/src/widgets/foo/Foo.vue` の `<style>` ブロックに `width: 32px` を含む
- **THEN** stylelint は px について error も warning も報告しない

#### Scenario: CI の lint ジョブが stylelint の error で fail する
- **WHEN** 生の hex または色関数を `<style>` に含む `.vue` を追加した PR で CI が走る
- **THEN** `lint` ジョブが fail する

### Requirement: テンプレートの SVG 色属性に生の色を書くと ESLint で error にする

`apps/admin` と `apps/reservation` の `src/` 配下の `.vue` テンプレートで、SVG の色属性（`stroke` / `fill` / `stop-color` / `flood-color` / `lighting-color`）に静的な値を書くとき、値が `currentColor` / `none` / `transparent` / `url(...)` のいずれでもなければ、ESLint が error を報告しなければならない（SHALL）。色は親要素の文字色（デザイントークン経由で指定する）を `currentColor` で引き継いで表現する。

CI の `lint` ジョブは `pnpm -r lint` を実行し、ESLint が error を報告したとき job を fail させなければならない（SHALL）。

本ルールは静的な属性値のみを対象とし、`:stroke="..."` のような動的な属性値は検知しない。部品の props として使われる `color` 属性（`color="accent"` 等）は対象外とする。

#### Scenario: SVG の stroke に生の hex があると error
- **WHEN** `apps/reservation/src/widgets/foo/Foo.vue` のテンプレートに `<path stroke="#fff" />` を含む
- **THEN** ESLint が `vue/no-restricted-static-attribute` の error を報告し、終了コードが 0 以外になる

#### Scenario: SVG の fill に色名があると error
- **WHEN** `apps/admin/src/widgets/foo/Foo.vue` のテンプレートに `<circle fill="white" />` を含む
- **THEN** ESLint が `vue/no-restricted-static-attribute` の error を報告する

#### Scenario: currentColor / none / url() は許容
- **WHEN** テンプレートに `<svg fill="none" stroke="currentColor">` と `<rect fill="url(#grad)" />` のみを含む
- **THEN** ESLint はこの属性について error を報告しない

#### Scenario: 部品の color props は対象外
- **WHEN** テンプレートに `<Kicker color="accent">` を含む
- **THEN** ESLint はこの属性について error を報告しない
