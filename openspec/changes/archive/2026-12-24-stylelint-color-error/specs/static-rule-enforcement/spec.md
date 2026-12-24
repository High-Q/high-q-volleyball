## REMOVED Requirements

### Requirement: HQ デザイントークン経ない生 px / 生 hex を stylelint で warning にする

**Reason**: 生の hex / 色名を error に上げるため（#311）。あわせて、実装されていなかった px / rgb の検知の記述を取り除き、実際に検知している内容に合わせる。見出しが「warning にする」を含むため、MODIFIED ではなく新しい見出しの要件に置き換える。
**Migration**: 「HQ デザイントークンを経ない生の hex / 色名を stylelint で error にする」要件を参照する。px / 色関数（`rgba(...)` 等）/ SVG 属性の色の検知は、別 Issue で扱う。

## ADDED Requirements

### Requirement: HQ デザイントークンを経ない生の hex / 色名を stylelint で error にする

リポジトリには `stylelint` および Vue SFC 対応の syntax / config が dev dependency として install されていなければならない（SHALL）。`apps/admin` と `apps/reservation` の `src/` 配下の `.vue` ファイル内 `<style>` ブロックと `.css` ファイルは、生の hex カラー（`#fff` 等）または名前付きカラー（`red` 等）を使用したとき、stylelint が error を報告しなければならない（SHALL）。`var(--hq-*)` によるデザイントークン参照は許容する（SHALL）。

`.vue` は Vue SFC 用の syntax で、`.css` は標準の CSS syntax で解析しなければならない（SHALL）。`.css` で使う Tailwind の at-rule（`@tailwind` / `@apply` / `@layer` / `@config` / `@screen`）は未知の at-rule として報告してはならない（SHALL NOT）。

CI の `lint` ジョブは `pnpm -r --if-present stylelint` を実行し、stylelint が error を報告したとき job を fail させなければならない（SHALL）。

本ルールは、色関数（`rgb()` / `rgba()` 等）による色指定、テンプレート内の属性（SVG の `stroke` 等）に書かれた色、生の px / rem 値を検知しない。`apps/lp/**`（#310 完了まで）と `packages/**` は検査対象外とする。

#### Scenario: .vue の style ブロックに生 hex があると error
- **WHEN** `apps/admin/src/widgets/foo/Foo.vue` の `<style>` ブロックに `color: #123456` を含む
- **THEN** stylelint が `color-no-hex` の error を報告し、終了コードが 0 以外になる

#### Scenario: .vue の style ブロックに色名があると error
- **WHEN** `apps/reservation/src/widgets/foo/Foo.vue` の `<style>` ブロックに `color: red` を含む
- **THEN** stylelint が `color-named` の error を報告する

#### Scenario: .css ファイルの生 hex も error
- **WHEN** `apps/admin/src/style.css` に `color: #fff` を含む
- **THEN** stylelint が `color-no-hex` の error を報告する

#### Scenario: var(--hq-*) と Tailwind の at-rule は許容
- **WHEN** `apps/admin/src/style.css` が `@tailwind base;` と `color: var(--hq-color-ink)` のみを含む
- **THEN** stylelint は error も warning も報告しない

#### Scenario: CI の lint ジョブが stylelint の error で fail する
- **WHEN** 生の hex を `<style>` に含む `.vue` を追加した PR で CI が走る
- **THEN** `lint` ジョブが fail する
