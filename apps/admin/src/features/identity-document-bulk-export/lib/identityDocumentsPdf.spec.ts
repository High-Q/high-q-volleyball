import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PdfDocumentPage } from "./identityDocumentsPdf";
import { A4_PORTRAIT, computeGridCells } from "./pdfGridLayout";

const h = vi.hoisted(() => ({
  drawText: vi.fn(),
  drawImage: vi.fn(),
  embedPng: vi.fn(),
  embedJpg: vi.fn(),
  embedFont: vi.fn(),
  addPage: vi.fn(),
  save: vi.fn(),
  jpgScaleToFit: vi.fn(),
  pngScaleToFit: vi.fn(),
}));

vi.mock("pdf-lib", () => ({
  PDFDocument: {
    create: async () => ({
      addPage: h.addPage,
      embedPng: h.embedPng,
      embedJpg: h.embedJpg,
      embedFont: h.embedFont,
      save: h.save,
    }),
  },
  StandardFonts: { Helvetica: "Helvetica" },
}));

const jpgEmbedded = { kind: "jpg", scaleToFit: h.jpgScaleToFit };
const pngEmbedded = { kind: "png", scaleToFit: h.pngScaleToFit };

beforeEach(() => {
  vi.clearAllMocks();
  h.addPage.mockReturnValue({
    drawText: h.drawText,
    drawImage: h.drawImage,
  });
  h.jpgScaleToFit.mockReturnValue({ width: 100, height: 60 });
  h.pngScaleToFit.mockReturnValue({ width: 90, height: 50 });
  h.embedJpg.mockResolvedValue(jpgEmbedded);
  h.embedPng.mockResolvedValue(pngEmbedded);
  h.embedFont.mockResolvedValue({});
  h.save.mockResolvedValue(new Uint8Array([1, 2, 3]));
});

const jpgImg = { bytes: new Uint8Array([0xff, 0xd8, 0xff]), format: "jpg" as const };
const pngImg = { bytes: new Uint8Array([0x89, 0x50]), format: "png" as const };

const docs = (n: number, images = [jpgImg, pngImg]): PdfDocumentPage[] =>
  Array.from({ length: n }, () => ({ documentTypeLabel: "drivers_license", images }));

async function build(pages: PdfDocumentPage[]) {
  const { buildIdentityDocumentsPdf } = await import("./identityDocumentsPdf");
  return buildIdentityDocumentsPdf(pages);
}

describe("buildIdentityDocumentsPdf", () => {
  it("5 件は 1 ページに収める", async () => {
    await build(docs(5));
    expect(h.addPage).toHaveBeenCalledTimes(1);
  });

  it("6 件目から次のページを作る", async () => {
    await build(docs(6));
    expect(h.addPage).toHaveBeenCalledTimes(2);
  });

  it("空入力ならページを作らない（0 件の扱いは呼び出し側が担う）", async () => {
    await build([]);
    expect(h.addPage).not.toHaveBeenCalled();
  });

  it("ページは A4 縦で作る", async () => {
    await build(docs(1));
    expect(h.addPage).toHaveBeenCalledWith([
      A4_PORTRAIT.width,
      A4_PORTRAIT.height,
    ]);
  });

  it("ラベルは ASCII の 'No.N  種別' でページをまたいで連番・日本語を含まない", async () => {
    await build(docs(7));
    const labels = h.drawText.mock.calls.map((c) => c[0] as string);
    expect(labels).toEqual(
      Array.from({ length: 7 }, (_, i) => `No.${i + 1}  drivers_license`),
    );
    // 日本語（ひらがな / カタカナ / 漢字）を含まない
    expect(labels.some((l) => /[぀-ヿ一-鿿]/.test(l))).toBe(false);
  });

  it("表面を左のマス・裏面を右のマスに、表 → 裏の順で描く", async () => {
    await build(docs(1));
    expect(h.drawImage).toHaveBeenCalledTimes(2);
    const [frontCall, backCall] = h.drawImage.mock.calls;
    expect(frontCall?.[0]).toBe(jpgEmbedded);
    expect(backCall?.[0]).toBe(pngEmbedded);
    expect(backCall?.[1].x).toBeGreaterThan(frontCall?.[1].x);
  });

  it("表面のみの書類は 1 枚だけ描く", async () => {
    await build(docs(1, [jpgImg]));
    expect(h.drawImage).toHaveBeenCalledTimes(1);
  });

  it("画像はマスの幅・高さに収めて、マスの左上に寄せて描く", async () => {
    await build(docs(2));
    const cells = computeGridCells(2, A4_PORTRAIT);
    expect(h.jpgScaleToFit).toHaveBeenCalledWith(
      cells[0]!.front.width,
      cells[0]!.front.height,
    );
    expect(h.pngScaleToFit).toHaveBeenCalledWith(
      cells[0]!.back.width,
      cells[0]!.back.height,
    );
    // 2 件目の表面: x はマス左端、上端はマス上端にそろう
    const secondFront = h.drawImage.mock.calls[2]?.[1];
    const cell = cells[1]!.front;
    expect(secondFront).toEqual({
      x: cell.x,
      y: cell.y + cell.height - 60,
      width: 100,
      height: 60,
    });
  });

  it("jpg は embedJpg / png は embedPng を使い分ける", async () => {
    await build(docs(1));
    expect(h.embedJpg).toHaveBeenCalledTimes(1);
    expect(h.embedPng).toHaveBeenCalledTimes(1);
  });

  it("保存結果の Uint8Array を返す", async () => {
    const out = await build(docs(1, [pngImg]));
    expect(out).toBeInstanceOf(Uint8Array);
    expect(h.save).toHaveBeenCalled();
  });
});
