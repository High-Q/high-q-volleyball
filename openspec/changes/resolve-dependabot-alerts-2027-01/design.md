## Context

2027-01-02 時点の master で、Dependabot の open アラートは 4 件。`pnpm audit` で Dependabot にまだ出ていない advisory も照らし合わせたが、4 件以外は受容中リスク一覧に載っているもの（domutils / minimatch 9・10 系 / glob 13 系の既存分 / parse5）だけだった。

| アラート | 重大度 | 経路 | 今の版 → 直る版 |
|---|---|---|---|
| #295 js-yaml | high | eslint 8 → @eslint/eslintrc → js-yaml | 4.3.2 → 4.3.3 |
| #294 minimatch 11 系 | medium | @typescript-eslint/* 8.77 → typescript-estree → minimatch | 11.0.23 → 11.0.25 |
| #296 glob | medium | @vue/test-utils 2.6 → js-beautify 2.0.3 → glob 13.0.7 | → 15.0.5 |
| #297 glob | low | 同上 | → 15.0.14 |

着手前の調査で分かったこと:

- **js-beautify 2.1.0（2026-12-30 公開）が glob を `^15.0.8`、editorconfig を `^4.0.3` に上げた**。@vue/test-utils 2.6.0（最新）は `js-beautify ^2.0.0` なので、ロックファイル上で js-beautify を 2.1.0 に進めるだけで、glob は 15 系の最新（15.0.21、両 advisory の修正版以上）に切り替わる
  - editorconfig 4 系は minimatch を `~11.0.10` で使うため、受容中の「minimatch 10 系（js-beautify 経由）」の経路も同時に消える
  - 2.1.0 は 2.0.3 と同じ GitHub Actions の trusted publishing（同じ OIDC 設定）から provenance 付きで公開されている
- @typescript-eslint/typescript-estree は最新の 8.79.0 でも `minimatch ^11.0.1` のまま。直るかどうかはロックファイルの再解決で 11.0.25 以上が選ばれるかで決まる（minimatch 11 系の最新は 11.0.33）
- js-yaml を使うのは eslint 8 系の `@eslint/eslintrc`（`^4.1.0`）だけ。既存のオーバーライド `>=4.3.2 <5` の下限を上げれば直る

## Goals / Non-Goals

**Goals:**

- Dependabot の open アラート 4 件を、dismiss せずに更新とオーバーライドだけで解消する
- `pnpm audit` に「直せるのに直していない」advisory を残さない
- 受容中リスク一覧を、更新後の解決木と一致させる

**Non-Goals:**

- minimatch 9 系（vue-tsc 2 系経由）: #424「vue-tsc を 3 系へ上げる」で扱う
- domutils / parse5 の受容中リスク: 親が未対応のまま（今回の調査でも変化なし）。一覧の行は変えない
- eslint 9 系以上への更新、Node の `engines` 下限の変更
- アプリのコード・DB・Edge Function・環境変数の変更

## Decisions

### D1. glob は js-beautify のロックファイル更新で直す（dismiss しない）

- Issue では「直る版はメジャーを跨ぐので、実測し直して `not_used` で dismiss」としていたが、js-beautify が同じメジャーの中で修正版の系統に対応したため、#417 の手順 1（親パッケージを同じメジャー内で更新）で直せる
- やり方: `pnpm update -r js-beautify` で孫依存の js-beautify を 2.1.0 に進める。package.json の宣言は変えない（@vue/test-utils の `^2.0.0` の範囲内の更新のため）
- 代替案:
  - `js-beautify` を `>=2.1.0 <3` でオーバーライドする → 将来ロックファイルを作り直しても下限が保たれる利点はあるが、直接書いていない親パッケージへのオーバーライドは後で外し忘れやすい。`pnpm update` でロックファイルが動かなかった場合だけの予備とする
  - glob を 15 系へメジャー跨ぎでオーバーライドする → #417 の規約（メジャーを跨がない）に反する。不採用

### D2. minimatch 11 系は ESLint 部品の更新で直し、ダメならオーバーライド

- ルートの `@typescript-eslint/eslint-plugin` / `@typescript-eslint/parser` を `^8.79.0` に揃えて更新する（#417 と同じく宣言範囲の下限ごと上げる）。typescript-eslint 8.79 の対応範囲は eslint `^8.57.0 || ^9 || ^10`・typescript `>=4.8.4 <6.1.0` で、今の eslint 8.57 系・typescript 5 系で満たしている
- 更新後、`pnpm why -r minimatch` で 11 系がすべて 11.0.25 以上になっていればオーバーライドは足さない。11.0.25 未満が残れば `minimatch@11` を `>=11.0.25 <12` でオーバーライドする
- D1 の js-beautify 更新で glob 15 系（`minimatch ^11.0.33`）・editorconfig 4 系（`~11.0.10`）も minimatch 11 系を使うようになる。これらも含めて 11 系全体で修正版以上になっていることを確かめる

### D3. js-yaml はオーバーライドの下限を上げる

- `"js-yaml": ">=4.3.2 <5"` → `">=4.3.3 <5"`。セレクタ・上限は変えない
- 親（eslint 8 系）の更新では直らない（`@eslint/eslintrc` の宣言が `^4.1.0` のまま）ため、#417 の手順 2 を使う

### D4. 受容中リスク一覧の更新

- 「glob 13 系」の行を外す（経路が解決木から消える）
- 「minimatch 10 系」の行を外す（editorconfig 3 系・glob 13 系の経路が消える）
- 「minimatch 9 系」の行はそのまま残す。dismiss 済みのアラート #247 / #261（minimatch、`tolerable_risk`）のコメントは「経路 ①（js-beautify 経由）」と「経路 ②（vue-tsc 経由）」の 2 本を書いているので、経路 ① が消えたことを追記した内容で dismiss し直す（理由は `tolerable_risk` のまま）
- 一覧の「〇〇時点」の日付を更新する

### D5. Node のバージョン差への対応

- js-beautify 2.1.0 の `engines` は `^22.22.2 || ^24.15.0 || >=26.0.0`。CI（`node-version: 22`）と Render（`NODE_VERSION=22`）は 22 系の最新を使うので満たしている
- ローカルは Node 22.16.0。`.npmrc` に `engine-strict` は無いので、`pnpm install` は警告を出すだけで止まらない
- Propose 時に、一時ディレクトリに 2.1.0 を入れて Node 22.16.0 で実行し、test-utils と同じ呼び方（`require('js-beautify')`）で HTML の整形が動くこと、その呼び方では glob も editorconfig も読み込まれないことを確かめた
- このため `engines` やローカル Node の更新は今回の必須作業にしない。Apply の `pnpm -r test` をローカル（22.16.0）と CI（22 系最新）の両方で通して確かめる

## Risks / Trade-offs

- [js-beautify 2.1.0 は公開から日が浅い] → 公開元は 2.0.3 と同じ trusted publishing（provenance 付き）。使われるのはテスト時のスナップショット整形だけで、本番の出力には入らない。テストで整形結果の差が出たら、差分の中身を見てから判断する（スナップショットを機械的に更新しない）
- [ESLint 部品の更新で新しい Lint 指摘が出る] → マイナー更新なので既定ルールは変わらない想定。出た場合はコードを直すか、ルールの変更内容を確かめて報告する
- [ローカルだけ Node が古い] → 警告のみで動くことは確かめ済み。将来 js-beautify が新しい Node の機能を使い始めた場合はローカルのテストで気づけるので、その時点で Node を上げる

## Migration Plan

- 依存の更新だけなので、DB や環境変数の移行は無い。master にマージすれば Render が再ビルドするが、アプリの出力は変わらない
- マージ後、Dependabot が 4 件のアラートを自動で「fixed」にすることを確かめる
- 戻す場合は、このコミットを revert すればロックファイルごと元に戻る
