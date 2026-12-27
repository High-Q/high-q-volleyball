## Context

master の Dependabot アラートは 33 件（critical 1 / high 17 / medium 15）。すべて `pnpm-lock.yaml` 内の孫依存。着手前に `pnpm why -r` で経路を、npm レジストリで親パッケージの最新版の依存を調べた結果は次のとおり。

| パッケージ | 件数 | 経路（親） | 調査結果 |
|---|---|---|---|
| cross-spawn | 3 | ESLint 8 本体 / テスト用 Vue 部品 → 整形ツール → glob | 同じ 7 系に修正版あり → オーバーライドで解消 |
| postcss-selector-parser | 2 | Tailwind 3 / ESLint の Vue プラグイン / stylelint | 既存オーバーライドの下限が修正版未満 → 引き上げで解消 |
| tar | 19 | Supabase CLI 2 系（古い版）のみ | Supabase CLI は 2 系の途中から配布形式が変わり、tar を依存に持たない → CLI を 2 系の最新へ上げれば tar が消える |
| css-what | 3 | 江東区クローラーの HTML パーサ → CSS セレクタ部品 | HTML パーサのパッチ更新で、セレクタ部品が修正版の系統（css-what 8 系）に切り替わる |
| domutils | 3 | ① 江東区クローラーの HTML パーサ ② stylelint 用の HTML 構文パーサ | ① は上記パッチ更新で修正版（4 系）に切り替わる。② は親を最新メジャーにしても 3 系のまま → **直せない** |
| glob | 1 | テスト用 Vue 部品 → 整形ツール | テスト用 Vue 部品のマイナー更新で、整形ツールが新版（glob 13 系）に切り替わる。ESLint 8 経由の glob 7 系は脆弱範囲外 |
| minimatch | 2 | ① TypeScript 用 ESLint 部品 ② 型チェックツール（vue-tsc 2 系）③ 整形ツール → editorconfig | ① はマイナー更新で修正版（11 系）に切り替わる。② は vue-tsc 3 系（メジャー）でしか外れない。③ は整形ツールの最新版でも修正版未対応の系統（10 系）のまま → **直せない** |

**Apply 中の追加調査**: 更新後に `pnpm audit` で最新の advisory と照らし合わせたところ、Dependabot にまだアラートとして出ていない advisory（2026-11〜12 公開）が見つかった。マージ直後にアラートが再び増えないよう、本変更で併せて扱う。

| パッケージ | 経路（親） | 調査結果 |
|---|---|---|
| ws | Supabase realtime / jsdom | 既存オーバーライドの下限が修正版未満 → 引き上げで解消 |
| semver（6 系・7 系） | ESLint 系・stylelint 系・editorconfig ほか | 各系統に修正版あり → 系統を限定したオーバーライドで解消 |
| parse5 | テスト環境の jsdom 25 系のみ | 修正版は 8 系のみ。jsdom 27 系以上（2 メジャー先）でしか外れない → **直せない** |
| glob（13 系） | 整形ツール（上の更新で入る 13 系） | 修正版は 14 系のみ。整形ツールの最新版が 13 系を要求 → **直せない**（更新前の 10 系には別の advisory #274 があり、どちらにしても開発専用の経路に残る） |
| domutils（追加 3 件） | stylelint 用 HTML 構文パーサ | 既存 3 件と同じ経路・同じ判断 |

既存 spec `monorepo-workspace` は「親更新を優先、オーバーライドはメジャーを跨がない」を定めているが、「どちらでも直せない場合」と「使われなくなったオーバーライド」の扱いは書かれていない。

江東区クローラー（GitHub Actions で 20 分ごと）と Supabase CLI（prd migration 適用・prd バックアップの GitHub Actions）は、開発ツールと違って運用中の自動処理で使われている。

## Goals / Non-Goals

**Goals:**
- 更新で直せる 28 件を、spec の決まり（親更新優先・メジャーを跨がない）どおりに解消する
- 直せない 5 件（domutils 3 / minimatch 2）と、Apply 中に見つかった直せない advisory（parse5 / glob 13 系 / domutils 追加分）は、経路を評価したうえで理由付きで dismiss し、見直しのきっかけを残す
- 江東区クローラーと Supabase CLI の動作が変わらないことを確かめる

**Non-Goals:**
- vue-tsc 3 系へのメジャー更新（minimatch を外しても、整形ツール経由の経路が残るためアラートは閉じない。型チェックの挙動が変わる大きな更新で、別に扱う）
- stylelint 用 HTML 構文パーサ（postcss-html）2 系へのメジャー更新（上げても domutils は修正版にならない）
- ESLint 9 / 10 への移行（#317 で扱う）
- jsdom 27 系以上へのメジャー更新（parse5 を外すには必要だが、5 パッケージのテスト環境に関わる大きな更新で、別に扱う）
- 開いたままの Dependabot PR（#320 / #322 / #324 / #335 / #336）の取り込み

## Decisions

### 決定 1: 経路ごとに「親更新」を優先し、オーバーライドは同じメジャー内で済むものだけにする

既存 spec の優先順位どおり、親の同一メジャー内更新で外せるものは親を上げる。cross-spawn は ESLint 8 本体が直接引き込んでおり、ESLint を上げるとメジャー移行になるため、7 系内の修正版へのオーバーライドで済ませる。postcss-selector-parser は既存オーバーライドの下限を最新 advisory の修正版へ引き上げる（セレクタと上限は変えない）。

- **採用**: 親の同一メジャー内更新 → だめなら同一メジャー内オーバーライド
- **不採用**: メジャーを跨ぐオーバーライド（例: tar を 8 系へ寄せる）。spec 違反であり、親が想定していない API で壊れる恐れがある

### 決定 2: tar は Supabase CLI を 2 系の最新へ上げて依存ごと消し、tar のオーバーライドを削除する

Supabase CLI は 2 系の途中から、CLI 本体を OS ごとの別パッケージで配布する形式に変わり、ダウンロード展開用の tar を使わなくなった。2 系の最新へ上げれば tar が解決木から消え、19 件がまとめて解消する。不要になる tar のオーバーライドは削除する（spec 追記の「使われなくなったオーバーライドの削除」）。

- **採用**: CLI を 2 系の最新へ更新（3 系へのメジャー更新はしない）
- **不採用**: 「tar は CLI のインストール時に公式配布物を展開するだけ」として dismiss。更新で直せるのに dismiss するのは spec の順序に反する

CLI は配布形式が変わるため、dev（project-ref を確認したうえで）に対して読み取り系・dry-run のコマンド（バージョン表示・migration 一覧・`db push --dry-run`・`db dump` のスキーマ出力）が今までどおり動くことを確かめる。prd を触るのはマージ後の通常運用（migration を含む PR の適用ジョブ、定期バックアップ）で、今回の PR に migration は含まれない。

### 決定 3: 江東区クローラーの HTML パーサはパッチ更新し、既存の HTML サンプルで読み取り結果の等価性を確かめる

HTML パーサの同一メジャー内のパッチ更新で、内部のセレクタ部品が新しいメジャー（css-what 8 系 / domutils 4 系）に切り替わる。新しい部品は ESM 専用で Node 20.19 以上が必要だが、クローラーは ESM で取り込んでおり、CI も Node 22 のため問題ない。クローラーは外部サイト（江東区スポーツネット）の HTML を処理するため、ここは dismiss ではなく必ず更新で直す経路にあたる。

読み取り結果の等価性は、既存の HTML サンプルを使った parse のテスト（空き枠・抽選・抽選申込の 3 種）で担保する。加えて、vitest ではなく実行時と同じ tsx で HTML パーサを取り込めることを確かめる。

### 決定 4: テスト用 Vue 部品と TypeScript 用 ESLint 部品はマイナー更新する

- テスト用 Vue 部品（@vue/test-utils）: 2 系内のマイナー更新で、整形ツールが新版に切り替わり、glob（1 件）と cross-spawn の 2 本目の経路が外れる。4 パッケージ（admin / reservation / lp / ui）の宣言範囲を揃えて更新する
- TypeScript 用 ESLint 部品（@typescript-eslint/*）: 8 系内のマイナー更新で minimatch の 1 経路が修正版になる。ESLint 8 と現行 TypeScript は peer の範囲内

### 決定 5: domutils と minimatch は、経路を評価して dismiss する

更新後も残る経路は次の 2 つで、いずれも入力は自分たちのリポジトリ内のファイルだけ。脆弱性はどちらも「悪意ある入力で CPU を食い潰す・パターン照合が誤る」種類で、第三者の入力が届かなければ発動しない。

- domutils: stylelint が `.vue` ファイルの `<style>` を取り出すときの HTML 構文解析のみ。開発時と CI でしか動かない
- minimatch / glob 13 系: vue-tsc 2 系が tsconfig の include パターンを、整形ツールが `.editorconfig` やファイル検索のパターンを照合するときのみ。テストと型チェックでしか動かない
- parse5: テスト環境（jsdom）が自分たちのコンポーネントの HTML を組み立てるときのみ。テストでしか動かない

dismiss は、マージ後に Dependabot が再計算し、本当に残ったアラートだけを対象に行う（理由は `tolerable_risk`、コメントに経路・判断理由・見直しのきっかけ）。同じ内容をドキュメント（インフラ・CI/CD 構成）の「Dependabot アラートの扱い」に受容中リスク一覧として残す。見直しのきっかけは「postcss-html が domutils 4 系に対応したとき」「整形ツールが editorconfig 4 系（minimatch 11 系）・glob 14 系に対応し、かつ vue-tsc を 3 系へ上げたとき」「jsdom を 27 系以上へ上げたとき」。Apply 時点で Dependabot 未発行の advisory は、マージ時点でアラートになっているものだけを dismiss し、残りは受容中リスク一覧に載せておいて、アラートが出たら同じ理由で dismiss する。

- **不採用**: vue-tsc 3 系への更新を今回に含める。整形ツール経由の minimatch が残るためアラートは閉じず、型チェックの挙動が変わる大きな更新を抱き合わせる理由がない

### 決定 6: spec に 2 要件を ADDED で追加する

`monorepo-workspace` に「更新で解消できない孫依存は経路を評価し理由を記録して dismiss する」「親更新で消えたパッケージのオーバーライドは削除する」を追加する。既存要件の見出し・本文は変えない。

## Risks / Trade-offs

- [江東区クローラーの HTML 読み取りが変わり、空き通知・抽選処理が止まる] → 既存の HTML サンプルによる parse テストで等価性を確認。tsx での取り込みも確認。マージ後は次回の定期実行（20 分以内）が成功することを Actions で確認する
- [Supabase CLI の配布形式変更で、prd migration 適用・バックアップのジョブが動かない] → dev に対して読み取り系・dry-run で動作確認。マージ後は次回の定期バックアップの成功を確認する。不具合時は CLI の宣言範囲だけ revert すれば戻る
- [（Apply 中に判明）新しい CLI は、旧 CLI が macOS キーチェーンに保存したログイン情報を読まない] → ローカルではマシンで 1 回 `supabase login` し直す（キーチェーンは共有で、新しい形式は旧 CLI でも読めることを確認済み）。手順を Supabase 運用ドキュメントに追記する。CI は環境変数のトークンを使うため影響しない
- [テスト用 Vue 部品の更新でテストの挙動が変わる] → `pnpm -r test` 全件と CI の e2e で確認する
- [TypeScript 用 ESLint 部品の更新で新しい Lint 指摘が出る] → 8 系内のマイナー更新で推奨ルールの中身は変わらない想定。出た場合は設定ではなくコード側で直すか、内容を見て判断を仰ぐ
- [dismiss した脆弱性が将来、外部入力の届く経路に入り込む] → 受容中リスク一覧に経路を書き、Dependabot の新規アラートで経路が変わったら見直す。dismiss は脆弱性 ID 単位のため、別の脆弱性は新しいアラートとして上がってくる
- [Dependabot アラートは default branch 基準] → 解消の確認と dismiss はマージ後に行う

## Migration Plan

1. オーバーライド（cross-spawn 追加・postcss-selector-parser 引き上げ・Apply 中に見つかった ws 引き上げ / semver 追加）
2. 親パッケージ更新（Supabase CLI・HTML パーサ・テスト用 Vue 部品・TypeScript 用 ESLint 部品）と tar オーバーライドの削除
3. `pnpm why -r` で 7 パッケージの解決版を確認し、残る経路が想定どおり（domutils は stylelint 経由のみ、minimatch は vue-tsc 2 系・整形ツール経由のみ）であることを確認
4. テスト・ビルド・型チェック・Lint、クローラーの tsx 取り込み、Supabase CLI の dev 確認、ローカルでの画面確認
5. ドキュメントと spec の更新 → PR → CI 緑 → マージ
6. マージ後: Dependabot の再計算を待ち、残った 5 件を理由付きで dismiss。クローラーの定期実行と、次回の prd バックアップの成功を確認する
7. ロールバック: `package.json` 群と `pnpm-lock.yaml` の差分を revert する（DB・設定変更なし）。dismiss は GitHub 上で reopen できる

## E2E 試験対象シナリオ

UI・振る舞いの変更はないため、新規 E2E は追加しない。既存 E2E（CI の e2e ジョブ）が緑であることで回帰がないことを確認する。

## Open Questions

なし
