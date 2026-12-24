## Context

- #311 で stylelint の `color-no-hex` / `color-named` を error にし、`.vue` の `<style>` と `src/**/*.css` を検査対象にした。色関数・テンプレート属性の色・生の px は「検知しない」と仕様に明記し、この Issue（#412）に回した。
- Propose 時の調査結果（2026-12-25）:
  - スタイル内の色関数は 7 箇所。同意バナー（admin / 予約サイトで同一内容）の背景・枠・影が各 3、admin のチェックイン切り替えのつまみの影が 1。値はいずれも HQ のインク色ではなく純粋な白・黒ベース
  - SVG 属性の生の色は予約サイトの 2 箇所（`stroke="#fff"`）。どちらも親要素に `text-white` が付いている。他の SVG は `stroke="currentColor"` / `fill="none"` だけ
  - `<style>` の px は 63 箇所。うち余白・位置のプロパティ（padding / margin / gap / top / left 等）は 3 箇所だけ。テンプレートの Tailwind 任意値の px は約 160 箇所
- デザイントークンは `packages/design-tokens` の HQ オブジェクトが唯一の源。CSS 変数（`tokens.css`）は生成スクリプトで作り、テストで食い違いを検出している。Tailwind preset は HQ オブジェクトから自動で展開する（色はキー名そのまま、影は `hq-` 接頭辞）。
- ESLint は eslint-plugin-vue 9 系を admin / 予約サイトで使っている。標準ルール `vue/no-restricted-static-attribute` は、属性名・値に正規表現を指定できる。

## Goals / Non-Goals

**Goals:**
- 7 箇所の色関数と 2 箇所の SVG 属性の色を、見た目を変えずにトークン / `currentColor` に置き換える
- スタイルの色関数を stylelint で、SVG 属性の生の色を ESLint で、error として止める
- 生の px を検知しないと決め、その理由を機械検知表と仕様に残す

**Non-Goals:**
- 既存トークンの値変更、影の色味を HQ のインク色に揃えること（見た目が変わる）
- Tailwind の色クラス・任意値（`text-white` / `bg-[...]` 等）の検知
- `:stroke="..."` のような動的な属性値の検知
- LP と `packages/**` の検査

## Decisions

### D1. 今と同じ値のトークンを、用途名で追加する

色にすりガラス面とその縁の 2 種、影に浮いたパネル用とつまみ用の 2 種を足す。値は今の直書きとまったく同じにする。

- 代替案: 既存の影（`sm` / `md`）に寄せる → 色味（純黒 → インク色）と広がりが変わり、見た目が変わる。完了条件「見た目が変わらない」に反するので却下
- 代替案: 影を `lg` / `xs` のような大きさの段階名にする → 既存の `sm` / `md` はインク色ベースで、今回の 2 種は純黒ベース。同じ段階に並べると「大きさだけ違う」と誤解させる。用途名にして、段階とは別物だと分かるようにする
- 色トークンは Tailwind preset に自動で展開される（`bg-glass` などが使えるようになる）。害はなく、preset 側の変更も不要

### D2. stylelint は `function-disallowed-list` で色関数を禁止する

`rgb` / `rgba` / `hsl` / `hsla` / `hwb` / `lab` / `lch` / `oklab` / `oklch` / `color` を禁止する。

- `color-mix()` は許可する。中に書く色は既存の hex / 色名ルールで止まるので、トークン同士を混ぜる正しい使い方だけが残る
- トークン定義（`packages/**`）は検査対象外のままなので、トークン側の `rgba(...)` は引っかからない
- 代替案: プロパティごとに値を正規表現で禁止する（`declaration-property-value-disallowed-list`）→ 対象プロパティを列挙し続ける必要があり、漏れやすい。却下

### D3. SVG 属性は ESLint の `vue/no-restricted-static-attribute` で「許可した値以外」を止める

対象属性は `stroke` / `fill` / `stop-color` / `flood-color` / `lighting-color`。値が `currentColor` / `none` / `transparent` / `url(...)` 以外なら error にする。

- 「生の色に見えるものを禁止」ではなく「許可した値以外を禁止」にする。hex だけを見ると `fill="white"` や `rgb(...)` を取りこぼすため
- `color` 属性は対象にしない。`Kicker` などの部品が `color="accent"` のような props を受け取っており、誤検知するため
- 代替案: Issue の当初案どおりレビューで担保する → 今回の 2 箇所はまさにレビューで見落とされていた。追加の依存なしで機械化できるので採用しない

### D4. 生の px は検知しない

proposal の「決めておきたいこと 2」のとおり。stylelint が見えるのは px のごく一部で、しかもその大半は部品固有の寸法。余白はすでにトークン経由がほぼ守られている。機械検知表に「検知しない」とその理由を書き、レビューで見る観点として残す。

### D5. 仕様の書き方

- `static-rule-enforcement` の stylelint 要件は、見出しが「生の hex / 色名」なので、色関数を含めると見出しと中身が食い違う。MODIFIED ではなく REMOVED + ADDED で見出しごと書き直す
- ESLint による SVG 属性の検知は、新しい要件として ADDED する
- `design-tokens` の「トークンカテゴリが必要十分にカバーされる」は見出しを変えずに MODIFIED で一覧を更新する。これまでの追加（カード表面色・薄い区切り線・余白 5・角丸 lg・イージング）が一覧から漏れていたので、あわせて実態に揃える

## Risks / Trade-offs

- [値を写し間違えて見た目が微妙に変わる] → トークンのテストで値を固定し、ローカルで同意バナー・チェックイン切り替え・アップロード画面を目視で確かめる
- [ESLint の許可リストにない正しい値（`inherit` 等）を将来使いたくなる] → 必要になったら許可リストに足す。今は使用 0 件なので最小限で始める
- [動的な属性値（`:fill="color"`）は素通り] → 仕様に「静的な属性値のみ」と明記する
- [Tailwind の `text-white` などトークン外の色クラスは残る] → Non-Goal として明記。必要なら別 Issue

## Migration Plan

- マージするだけで反映される。DB・環境変数・デプロイ設定の変更はない
- 戻す場合は PR を revert する
