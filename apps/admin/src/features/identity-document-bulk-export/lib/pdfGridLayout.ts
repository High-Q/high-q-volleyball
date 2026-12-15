/**
 * #401 本人確認書類 PDF のマス配置計算（pdf-lib 非依存の純粋関数）。
 *
 * - A4 縦 1 ページに 5 行。1 行 = 1 書類で、左のマスに表面・右のマスに裏面（1 ページ画像 10 枚）。
 * - 各行の上に ASCII ラベル用の帯を取り、残りの高さをマスに使う。
 * - 座標は pdf-lib と同じ左下原点・単位 pt。
 *
 * 関連: openspec/specs/admin-identity-document-export/spec.md
 */
export interface GridPageSize {
  width: number;
  height: number;
}

export interface GridRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GridCell {
  pageIndex: number;
  /** ラベル文字列のベースライン位置 */
  label: { x: number; y: number };
  front: GridRect;
  back: GridRect;
}

/** pdf-lib の PageSizes.A4 と同じ値（pt） */
export const A4_PORTRAIT: GridPageSize = { width: 595.28, height: 841.89 };

export const ROWS_PER_PAGE = 5;
export const PAGE_MARGIN = 24;
export const COLUMN_GAP = 12;
export const ROW_GAP = 12;
export const LABEL_SIZE = 9;
export const LABEL_GAP = 4;

export function computeGridCells(
  count: number,
  pageSize: GridPageSize,
): GridCell[] {
  const cellWidth = (pageSize.width - PAGE_MARGIN * 2 - COLUMN_GAP) / 2;
  const rowHeight =
    (pageSize.height - PAGE_MARGIN * 2 - ROW_GAP * (ROWS_PER_PAGE - 1)) /
    ROWS_PER_PAGE;
  const cellHeight = rowHeight - LABEL_SIZE - LABEL_GAP;

  const frontX = PAGE_MARGIN;
  const backX = PAGE_MARGIN + cellWidth + COLUMN_GAP;

  const cells: GridCell[] = [];
  for (let i = 0; i < count; i++) {
    const row = i % ROWS_PER_PAGE;
    const rowTop = pageSize.height - PAGE_MARGIN - row * (rowHeight + ROW_GAP);
    const cellY = rowTop - rowHeight;
    cells.push({
      pageIndex: Math.floor(i / ROWS_PER_PAGE),
      label: { x: frontX, y: rowTop - LABEL_SIZE },
      front: { x: frontX, y: cellY, width: cellWidth, height: cellHeight },
      back: { x: backX, y: cellY, width: cellWidth, height: cellHeight },
    });
  }
  return cells;
}
