import type { ImageFormat } from "./imageFormat";
import {
  A4_PORTRAIT,
  LABEL_SIZE,
  computeGridCells,
  type GridRect,
} from "./pdfGridLayout";

/**
 * #172 / #401 本人確認書類 PDF ビルダ。`pdf-lib` を dynamic import してメインバンドルに含めない。
 *
 * - A4 縦 1 ページに 5 行。1 行 = 1 書類で、左に表面・右に裏面（1 ページ画像 10 枚）。配置は pdfGridLayout。
 * - 各行の上に ASCII ラベル（通し番号 + 英語書類種別）のみ。通し番号はページをまたいで続く。
 * - 日本語テキストは描画しない（pdf-lib 標準フォントが CJK 非対応）。氏名は書類画像自体で突合。
 * - jpg は embedJpg / png は embedPng。画像は縦横比を保ってマスに収め、マスの左上に寄せる。
 * - 行の順は呼び出し側（オーケストレーション）が CSV 会員行順で渡す。
 *
 * 関連: openspec/specs/admin-identity-document-export/spec.md
 */
export interface PdfPageImage {
  bytes: Uint8Array;
  format: ImageFormat;
}

export interface PdfDocumentPage {
  /** 英語（ASCII）の書類種別ラベル。日本語を渡してはならない。 */
  documentTypeLabel: string;
  /** 表 → 裏 の順の画像。0〜2 枚（0 枚は呼び出し側の「書類なし」用）。 */
  images: PdfPageImage[];
}

export async function buildIdentityDocumentsPdf(
  pages: PdfDocumentPage[],
): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);

  const cells = computeGridCells(pages.length, A4_PORTRAIT);
  let page: ReturnType<typeof pdf.addPage> | undefined;
  let currentPageIndex = -1;

  for (const [i, entry] of pages.entries()) {
    const cell = cells[i]!;
    if (cell.pageIndex !== currentPageIndex) {
      page = pdf.addPage([A4_PORTRAIT.width, A4_PORTRAIT.height]);
      currentPageIndex = cell.pageIndex;
    }

    // ASCII ラベルのみ（例: "No.1  drivers_license"）
    page!.drawText(`No.${i + 1}  ${entry.documentTypeLabel}`, {
      x: cell.label.x,
      y: cell.label.y,
      size: LABEL_SIZE,
      font,
    });

    const slots: GridRect[] = [cell.front, cell.back];
    for (const [k, img] of entry.images.slice(0, slots.length).entries()) {
      const slot = slots[k]!;
      const embedded =
        img.format === "png"
          ? await pdf.embedPng(img.bytes)
          : await pdf.embedJpg(img.bytes);
      const scaled = embedded.scaleToFit(slot.width, slot.height);
      page!.drawImage(embedded, {
        x: slot.x,
        y: slot.y + slot.height - scaled.height,
        width: scaled.width,
        height: scaled.height,
      });
    }
  }

  return pdf.save();
}
