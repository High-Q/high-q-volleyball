## Why

#417 で、Dependabot の minimatch アラート #247 / #261 を `tolerable_risk` で dismiss した。脆弱な minimatch 9 系が実際に動く経路は、型チェックツール（vue-tsc 2 系）の内部部品だけで、受容中リスク一覧には「vue-tsc を 3 系へ上げたとき」を見直しのきっかけとして載せている。vue-tsc 3 系は minimatch を使わないため、上げればこの経路ごと消え、受け入れているリスクを 1 つ減らせる。vue-tsc 2 系自体も古くなっているので、ツールチェーンを新しく保つ意味もある。

## What Changes

- **型チェックツール（vue-tsc）を 3 系へ上げる**
  - 対象は、Vue の型チェックをしている 4 パッケージ（admin / reservation / lp / ui）。全部を同じ版に揃え、2 系を残さない
  - 型チェックのやり方（コマンド・設定）は変えない。新しい型エラーが出たらコードの側で直し、チェックを緩めない
- **受容中リスク一覧から minimatch 9 系の行を外す**
  - 更新で経路が依存から消えるため。dismiss 済みのアラート #247 / #261 は、マージ後に「直った」扱い（fixed）へ移す
- 依存ルールの spec に「受け入れている孫依存のリスクは、見直しのきっかけに挙げた親の更新がメジャー更新でも、その更新で解消して一覧から外す」を追記する
- **Issue 記載からの変更点**
  - Issue には「js-beautify 経由の minimatch 10 系のアラートは残るので、dismiss 理由を `not_used` に変える」とあった。この経路は #431 で js-beautify が新しい版になったときに既に消えているため、今回やることは無い

## Capabilities

### New Capabilities
<!-- なし -->

### Modified Capabilities
- `monorepo-workspace`: 受け入れている孫依存の脆弱性について、見直しのきっかけとして挙げた親（直接依存）の更新がメジャー更新であっても、その更新で脆弱版を外し、受容中リスク一覧と dismiss 済みアラートを実態に合わせる要件を追加する

## Impact

- 4 パッケージの `package.json`（vue-tsc の宣言範囲）と `pnpm-lock.yaml`
- 変わるのは型チェックで使う部品だけ。3 アプリ（admin / reservation / lp）の出力、DB、Edge Function、環境変数、江東区クローラーは変わらない
- Propose 時に試しに上げたところ、型エラーは 0 件で、わざと入れた型エラーは正しく検出された（詳細は design.md）
- ドキュメント: インフラ・CI/CD 構成の受容中リスク一覧
