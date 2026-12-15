## MODIFIED Requirements

### Requirement: 承認済み書類のみの抽出

本人確認書類 PDF は MUST `identity_documents.status = 'approved'` の書類のみを対象とする。`pending` / `rejected` の書類は MUST 含めない SHALL。マスク漏れ削除済み（`storage_path_front IS NULL` かつ `storage_path_back IS NULL`）の書類は実体が無いため MUST 含めない。

書類種別による除外は行わない（`document_type = 'my_number_card_masked'` の承認済み書類も含める）。

選択会員のうち承認済み書類を 1 件も持たない会員は MUST 名簿 CSV には載せる（在籍会員名簿として）一方、PDF には当該会員の行を作らず、ダウンロード結果サマリで「承認済み書類なし」として通知する SHALL。

#### Scenario: approved のみ抽出
- **WHEN** ある会員が approved 1 件 + pending 1 件 + rejected 1 件の書類を持つ状態でエクスポートする
- **THEN** PDF にはその会員の approved 1 件分の画像のみが含まれ、pending / rejected は含まれない

#### Scenario: マスク漏れ削除済みは除外
- **WHEN** approved だが `storage_path_front` / `storage_path_back` がともに NULL の書類が選択会員に含まれる
- **THEN** その書類は PDF に含まれず、取得対象外として扱われる

#### Scenario: マイナンバーカード（承認済み）は含む
- **WHEN** 選択会員が `document_type = 'my_number_card_masked'` の approved 書類を持つ
- **THEN** その画像が PDF に含まれる

#### Scenario: 承認済み書類ゼロの会員
- **WHEN** 選択会員のうち 1 名が承認済み書類を 1 件も持たない
- **THEN** その会員は名簿 CSV には載るが PDF に行は作られず、結果サマリに「承認済み書類なし」として表示される

## REMOVED Requirements

### Requirement: 本人確認書類 PDF（1 ファイル集約・会員ごとページ）
**Reason**: 役所提出は紙印刷のため、1 書類 1 ページでは紙が多くなる。1 ページに画像 10 枚（5 書類の表裏）を並べる出力に置き換える。
**Migration**: 「本人確認書類 PDF（1 ファイル集約・1 ページ画像 10 枚）」要件を参照。ZIP 内のファイル名・呼び出し方は変わらない。

## ADDED Requirements

### Requirement: 本人確認書類 PDF（1 ファイル集約・1 ページ画像 10 枚）

ZIP は MUST `本人確認書類.pdf` を 1 ファイル同梱する SHALL。PDF は選択会員の**承認済み書類画像のみ**を 1 つのファイルに集約する。

- 用紙は MUST A4 縦とし、1 ページを **2 列 × 5 行の 10 マス**（1 マス = 画像 1 枚）に分ける SHALL。1 行に承認済み書類 1 件を割り当て、左のマスに表面画像、`storage_path_back` がある場合は右のマスに裏面画像を配置する SHALL（1 ページあたり最大 5 件・画像 10 枚）。
- 行は MUST 名簿 CSV の会員行順に上から下へ詰める SHALL。5 件を超える場合は MUST 次のページに続ける SHALL。ページ数は書類件数を 5 で割って切り上げた数とし、最終ページの余った行は空白とする。
- 各行は MUST 上部に **ASCII のラベル（PDF 全体での通し番号 + 英語の書類種別）** を記す SHALL。画像は MUST 縦横比を保ったまま自分のマスに収め、隣のマスやページの外にはみ出さない SHALL。
- **氏名などの日本語テキストはページに描画しない**（pdf-lib 標準フォントが CJK 非対応のため）。氏名の突合は書類画像自体に写る氏名で行う。
- jpg / png 混在に対応するため、画像は MUST 拡張子またはマジックバイトで判定し、`embedJpg` / `embedPng` を使い分ける SHALL。判定不能・埋め込み失敗の画像は取得失敗として結果サマリに記録する。
- 承認済み書類が 1 件も無い場合も、PDF は MUST 開ける 1 ページとして出力する SHALL。

#### Scenario: 5 件（画像 10 枚）で 1 ページに収まる
- **WHEN** 表裏 2 画像の承認済み書類（各 1 件）を持つ会員 5 名をエクスポートする
- **THEN** PDF は A4 縦の 1 ページで、5 行それぞれに表面（左）と裏面（右）が配置され、画像は計 10 枚になる

#### Scenario: 6 件目から次のページ
- **WHEN** 承認済み書類を持つ会員 6 名をエクスポートする
- **THEN** PDF は 2 ページになり、1 ページ目に 5 件、2 ページ目の 1 行目に 6 件目が配置され、残りの行は空白になる

#### Scenario: 名簿順に上から並ぶ
- **WHEN** 名簿 CSV の 1〜3 行目の会員がそれぞれ承認済み書類を 1 件持つ
- **THEN** 1 行目の会員の書類がページの 1 行目、2 行目の会員が 2 行目、3 行目の会員が 3 行目に配置される

#### Scenario: 各行に ASCII ラベルが付く
- **WHEN** 承認済み書類を 7 件含めてエクスポートする
- **THEN** 各行の上部に `No.1`〜`No.7` の通し番号（ページをまたいで連番）と英語の書類種別が表示され、日本語テキストは描画されない

#### Scenario: 表面のみの書類
- **WHEN** `storage_path_front` のみで `storage_path_back IS NULL` の approved 書類
- **THEN** その行の左のマスに表面画像のみが配置され、右のマスは空白になる

#### Scenario: 画像がはみ出さない
- **WHEN** 縦長・横長・正方形など縦横比の異なる画像を含めてエクスポートする
- **THEN** すべての画像は縦横比を保ったまま自分のマスに収まり、隣のマスやページの外にはみ出さない

#### Scenario: jpg と png の混在埋め込み
- **WHEN** 選択会員の承認済み画像に jpg と png が混在する
- **THEN** いずれの形式も PDF に正しく埋め込まれる

#### Scenario: 承認済み書類ゼロでも開ける PDF
- **WHEN** 選択会員の誰も承認済み書類を持たない状態でエクスポートする
- **THEN** `本人確認書類.pdf` は 1 ページの PDF として出力され、名簿 CSV とともに ZIP に含まれる
