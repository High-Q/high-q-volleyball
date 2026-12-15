# Tasks: 本人確認書類 PDF を 1 ページ 10 枚（5 人分の表裏）で出力

> **承認ゲート**: Proposal / Design / Task の合意後に Apply 開始。ロジック変更のため 2・3 は TDD（RED→GREEN→REFACTOR）。
> テスト実行は `pnpm -r test` または `pnpm --filter @high-q/admin test`（ルート直の `pnpm exec vitest run` は jsdom が効かないため使わない）。
> コミット粒度: 原則 1 グループ = 1 コミット。

## 1. Setup

- [x] 1.1 Issue #401 と `feature/401-identity-documents-pdf-grid-layout` ブランチ（起票・作成済み）を確認し、change ディレクトリだけをステージしてコミットする（他 change の未追跡ファイルは含めない）

## 2. マス座標計算（TDD）

- [x] 2.1 `apps/admin/src/features/identity-document-bulk-export/lib/pdfGridLayout.ts` を新設し、pdf-lib に依存しない純粋関数 `computeGridCells(count, pageSize)` を実装する
  - 定数: `ROWS_PER_PAGE = 5`（1 行 = 1 書類、左に表・右に裏の 2 列）/ 用紙 `PAGE_SIZE` = A4 縦（595.28 × 841.89pt）/ `PAGE_MARGIN = 24` / `COLUMN_GAP = 12` / `ROW_GAP = 12` / `LABEL_SIZE = 9` / `LABEL_GAP = 4`（単位 pt）
  - 返り値（件数ぶんの配列）: `{ pageIndex, label: { x, y }, front: Rect, back: Rect }`、`Rect = { x, y, width, height }`（pdf-lib と同じ左下原点）
  - マス幅 = (ページ幅 − 余白×2 − 列間) ÷ 2、行の高さ = (ページ高 − 余白×2 − 行間×4) ÷ 5。行の高さからラベル分（`LABEL_SIZE + LABEL_GAP`）を除いた高さがマス高。`front` は左、`back` は右で、同じ高さに並ぶ
  - 並びは i 番目 → `pageIndex = floor(i / 5)`、`row = i % 5`（row 0 がページ最上段）
  - A4 縦でマスは約 268 × 136pt（横長カードで約 76mm 幅）になる。行数は定数だけで差し替えられるようにする
- [x] 2.2 `pdfGridLayout.spec.ts` を追加: 0 件 → 空配列 / 5 件 → 全て pageIndex 0 / 6 件 → 6 件目が pageIndex 1 の 1 行目 / 1〜3 件目が上から順 / 全てのマスがページ内に収まる / 同じページ内のマス同士が重ならない / 表面のマスが左・裏面のマスが右で同じ高さ

## 3. PDF ビルダの書き換え（TDD）

- [x] 3.1 `identityDocumentsPdf.spec.ts` を先に新しい仕様へ書き換える（RED）: 5 件 → `addPage` 1 回 / 6 件 → 2 回 / 0 件 → 0 回 / `addPage` に A4 縦のサイズを渡す / ラベルが `No.1`〜`No.7` でページをまたいで連番・日本語を含まない / 表裏 2 画像の書類は `drawImage` が表面 → 裏面の順で、裏面の x が表面より右 / 表面のみの書類は `drawImage` 1 回 / 描画した画像がそのマスの枠内に収まる（`scaleToFit` の引数がマスの幅・高さであること）/ jpg・png の使い分けと `save` の戻り値は既存テストを維持。用紙サイズは `pdfGridLayout` の `A4_PORTRAIT`（`PageSizes.A4` と同値）を使い、pdf-lib のモックには追加しない
- [x] 3.2 `buildIdentityDocumentsPdf` を `computeGridCells` を使う形に書き換える（GREEN）
  - 入出力の型（`PdfDocumentPage[]` → `Uint8Array`）は変えない。呼び出し側 `useBulkExport.ts` は変更しない
  - `pageIndex` が変わるたびに `pdf.addPage(PAGE_SIZE)`。ラベル `No.{通し番号}  {documentTypeLabel}` を `label` 位置に `LABEL_SIZE` で描画
  - `images[0]` を `front` マス、`images[1]` を `back` マスに `scaleToFit(マス幅, マス高)` で収め、マスの左上に寄せて描画（y = マス上端 − 縮小後の高さ）
  - ファイル冒頭の JSDoc を「1 書類 1 ページ」から「1 ページ画像 10 枚（1 行 = 1 書類、左に表・右に裏）」に更新し、参照先を `openspec/specs/admin-identity-document-export/spec.md` に直す
- [x] 3.3 リファクタ: `identityDocumentsPdf.ts` に残った旧レイアウト定数（`PAGE_MARGIN` / `LABEL_GAP` / `IMAGE_GAP` 等）を削除し、`pnpm --filter @high-q/admin test` が緑であることを確認

## 4. 最終確認

- [x] 4.1 `pnpm --filter @high-q/admin typecheck` / `pnpm --filter @high-q/admin lint` / `pnpm depcruise` / `pnpm -r test` / `pnpm --filter @high-q/admin build` を通す
- [x] 4.2 実際の pdf-lib でダミー画像（横長カード・縦長写真・正方形の jpg / png を 7 件、うち表面のみ 2 件）から PDF を生成する一時スクリプトをリポジトリ外（`/tmp`）で実行し、生成 PDF を開いて 2 ページ・配置順・はみ出し無しを目視確認する（スクリプトはコミットしない）
- [x] 4.3 `verify-locally` Skill で動作確認案内を作り、翔太郎くんに渡す（`pnpm dev:login` 併記・root `.env.local` の存在確認）。確認観点: dev の `/members` で全員選択 → ダウンロード → `本人確認書類.pdf` が A4 縦・1 ページ 5 人（画像 10 枚）で出る / 6 件以上で改ページ / **実際に印刷して氏名・住所（裏面の備考欄も）が読める** / `会員名簿.csv` と結果ダイアログは従来どおり
- [ ] 4.4 翔太郎くんの OK 後に push・PR 作成（本文に Issue 番号と Test Plan）。`gh pr checks --watch` で CI を見届ける

## 5. Sync（ship 時）

- [ ] 5.1 `docs/06-品質・セキュリティ/08-本人確認書類取扱SOP.md` §3 を更新: 一括ダウンロードの PDF 説明を「A4 縦・1 ページ画像 10 枚（1 行 = 1 人、左に表・右に裏）」に、江東区提出運用の「後処理でグリッド化」を「アプリが 1 ページ 10 枚で出力（後処理は対象者の絞り込みと住所補記のみ）」に直す
- [ ] 5.2 `openspec archive identity-documents-pdf-grid-layout -y` で delta を specs に反映して archive へ移動
