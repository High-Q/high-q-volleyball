import { describe, expect, it } from "vitest";
import {
  A4_PORTRAIT,
  ROWS_PER_PAGE,
  computeGridCells,
  type GridRect,
} from "./pdfGridLayout";

const right = (r: GridRect) => r.x + r.width;
const top = (r: GridRect) => r.y + r.height;

function overlaps(a: GridRect, b: GridRect): boolean {
  return a.x < right(b) && b.x < right(a) && a.y < top(b) && b.y < top(a);
}

describe("computeGridCells", () => {
  it("0 件なら空配列", () => {
    expect(computeGridCells(0, A4_PORTRAIT)).toEqual([]);
  });

  it("1 ページは 5 行（画像 10 枚）", () => {
    expect(ROWS_PER_PAGE).toBe(5);
  });

  it("5 件はすべて 1 ページ目に収まる", () => {
    const cells = computeGridCells(5, A4_PORTRAIT);
    expect(cells).toHaveLength(5);
    expect(cells.every((c) => c.pageIndex === 0)).toBe(true);
  });

  it("6 件目は 2 ページ目の 1 行目に置かれる", () => {
    const cells = computeGridCells(6, A4_PORTRAIT);
    expect(cells[5]?.pageIndex).toBe(1);
    expect(cells[5]?.front).toEqual(cells[0]?.front);
    expect(cells[5]?.back).toEqual(cells[0]?.back);
    expect(cells[5]?.label).toEqual(cells[0]?.label);
  });

  it("1〜3 件目は上の行から順に並ぶ", () => {
    const [a, b, c] = computeGridCells(3, A4_PORTRAIT);
    expect(a!.front.y).toBeGreaterThan(b!.front.y);
    expect(b!.front.y).toBeGreaterThan(c!.front.y);
    expect(a!.front.x).toBe(b!.front.x);
    expect(b!.front.x).toBe(c!.front.x);
  });

  it("すべてのマスとラベルがページ内に収まる", () => {
    const { width, height } = A4_PORTRAIT;
    for (const cell of computeGridCells(5, A4_PORTRAIT)) {
      for (const r of [cell.front, cell.back]) {
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(right(r)).toBeLessThanOrEqual(width);
        expect(top(r)).toBeLessThanOrEqual(height);
      }
      expect(cell.label.y).toBeGreaterThan(top(cell.front));
      expect(cell.label.y).toBeLessThanOrEqual(height);
    }
  });

  it("同じページ内のマス同士が重ならない", () => {
    const rects = computeGridCells(5, A4_PORTRAIT).flatMap((c) => [
      c.front,
      c.back,
    ]);
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        expect(overlaps(rects[i]!, rects[j]!)).toBe(false);
      }
    }
  });

  it("表面のマスが左・裏面のマスが右で、同じ高さに並ぶ", () => {
    const [cell] = computeGridCells(1, A4_PORTRAIT);
    expect(right(cell!.front)).toBeLessThan(cell!.back.x);
    expect(cell!.back.y).toBe(cell!.front.y);
    expect(cell!.back.height).toBe(cell!.front.height);
    expect(cell!.back.width).toBe(cell!.front.width);
  });

  it("A4 縦では免許証サイズの画像が実物の約 9 割（幅 76mm 前後）で収まる", () => {
    const [cell] = computeGridCells(1, A4_PORTRAIT);
    // 85.6 x 54mm のカードを縦横比を保って収めたときの幅（mm）
    const cardRatio = 85.6 / 54;
    const fittedWidthPt = Math.min(
      cell!.front.width,
      cell!.front.height * cardRatio,
    );
    const fittedWidthMm = (fittedWidthPt / 72) * 25.4;
    expect(fittedWidthMm).toBeGreaterThan(74);
    expect(fittedWidthMm).toBeLessThan(80);
  });
});
