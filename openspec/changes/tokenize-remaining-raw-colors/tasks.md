## 1. デザイントークンの追加（D1・テスト先行）

- [x] 1.1 `packages/design-tokens/src/index.test.ts` に、`HQ.color.glass === "rgba(255,250,240,0.72)"` / `HQ.color.glassBorder === "rgba(255,255,255,0.45)"` / `HQ.shadow.floating === "0 8px 32px rgba(0,0,0,0.12)"` / `HQ.shadow.knob === "0 1px 2px rgba(0,0,0,0.15)"` を確かめるテストを追加し、`pnpm --filter @high-q/design-tokens test` が失敗することを確認する
- [x] 1.2 `packages/design-tokens/src/index.ts` の `color` に `glass` / `glassBorder`、`shadow` に `floating` / `knob` を追加する（用途を JSDoc で 1 行ずつ添える。値は 1.1 と同じ）
- [x] 1.3 `pnpm --filter @high-q/design-tokens build:tokens` で `tokens.css` を再生成し、`--hq-color-glass` / `--hq-color-glass-border` / `--hq-shadow-floating` / `--hq-shadow-knob` が出力されたことを確認する。design-tokens のテストが通ることを確認する
- [x] 1.4 `packages/tailwind-preset/src/index.test.ts` に `shadow-hq-floating` / `shadow-hq-knob` と `glass` / `glass-border` 色の展開を確かめる期待値を追加し、preset のテストが通ることを確認する（preset 本体は自動展開なので変更しない）

## 2. 検知ルールの追加（赤を確認）

- [x] 2.1 `.stylelintrc.cjs` に `"function-disallowed-list": [["rgb", "rgba", "hsl", "hsla", "hwb", "lab", "lch", "oklab", "oklch", "color"]]` を追加する（D2）。冒頭コメントの「検知しないもの」を、色関数を外して「テンプレート属性の色（ESLint で検知）/ 生の px・rem（理由つき）」に書き直す
- [x] 2.2 `.eslintrc.js` の admin / reservation の override に `vue/no-restricted-static-attribute` を error で追加する（D3）。`key` は `/^(stroke|fill|stop-color|flood-color|lighting-color)$/`、`value` は `/^(?!(?:currentColor|none|transparent)$)(?!url\()/i`、`message` は「SVG の色は currentColor で親の文字色（トークン）を引き継ぐ」旨にする
- [x] 2.3 `pnpm -r --if-present stylelint` で色関数 7 件（admin 4・予約サイト 3）が error、`pnpm -r lint` で `stroke="#fff"` 2 件が error になることを確認・記録する

## 3. 生の色の置き換え

- [x] 3.1 admin / 予約サイトの `widgets/consent-banner/ui/ConsentBanner.vue` の背景・枠・影を `var(--hq-color-glass)` / `var(--hq-color-glass-border)` / `var(--hq-shadow-floating)` に置き換える
- [x] 3.2 admin `features/reservation-checkin/ui/CheckinToggle.vue` のつまみの影を `var(--hq-shadow-knob)` に置き換える
- [x] 3.3 予約サイト `pages/SignupIdentityPage/components/SuccessBanner.vue` / `UploadSlot.vue` の `stroke="#fff"` を `stroke="currentColor"` に置き換える（親要素の `text-white` を引き継ぐ）
- [x] 3.4 `pnpm -r --if-present stylelint` と `pnpm -r lint` が error なしで通ることを確認する

## 4. 検知の確認（一時ファイル）

- [x] 4.1 一時ファイル `apps/admin/src/ZzProbe.vue` を置く。テンプレートに `<svg fill="none" stroke="currentColor"><circle fill="white" /><rect fill="url(#g)" /></svg>` と `<Kicker color="accent" />` 相当、`<style>` に `background: hsl(0 0% 100%);` / `background: color-mix(in srgb, var(--hq-color-paper) 50%, transparent);` / `width: 32px;` を書く
- [x] 4.2 stylelint が `hsl(...)` だけを error にし、`color-mix(...)` と `32px` は報告しないことを確認する。ESLint が `fill="white"` だけを error にし、`currentColor` / `none` / `url(...)` / `color="accent"` は報告しないことを確認する。確認後、一時ファイルを削除する

## 5. ドキュメント

- [x] 5.1 `docs/03-アーキテクチャ/04-開発・コーディング規約.md` の機械検知表で、stylelint 行に色関数を加え、ESLint の SVG 色属性の行を追加する。表の下の注記を「生の px / rem は検知しない」とその理由（Tailwind 任意値が大半で stylelint から見えない／`<style>` の px は部品固有の寸法がほとんど／余白はトークン経由がほぼ守られている）に書き直し、`:stroke` のような動的な値と Tailwind の色クラスは検知しないことも書く
- [x] 5.2 `CLAUDE.md`（Pillar 2 の機械検知表）の stylelint 行を「生 hex / 色名 / 色関数禁止」にし、SVG 色属性の ESLint 行を追加する
- [x] 5.3 `openspec/project.md` の stylelint の記述に色関数を加え、SVG 色属性を ESLint で止めることを追記する
- [x] 5.4 「色関数は検知しない」「SVG 属性はレビューで確認」と書いた箇所が他に残っていないか、`docs` / `openspec/specs` / `CLAUDE.md` / 設定ファイルのコメントを grep で確認する（archive 配下は対象外）

## 6. 最終確認

- [ ] 6.1 `pnpm -r test`、`pnpm -r lint`、`pnpm -r --if-present stylelint`、`pnpm -r typecheck` が通ることを確認する
- [ ] 6.2 verify-locally で確認手順を作って翔太郎くんに案内し、OK をもらう。admin（同意バナー・チェックイン切り替えの ON / OFF）と予約サイト（同意バナー・本人確認書類アップロード画面の完了表示とチェックマーク）の見た目が master と変わらないことを確かめてもらう。同意バナーは localStorage の `hq.consent.v1` を消すと再表示される
- [ ] 6.3 OK をもらったら PR を作成する（本文に Issue #412 を紐付け、CI が緑になるまで見届ける）
