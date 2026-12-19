import type { TextContent } from "pdfjs-dist/types/src/display/api";
import { loadPdf } from "../pdfjs";
import type { PDFPageProxy } from "../pdfjs";
import { ActualTextReader, applyActualTexts, needsActualText } from "./actualText";
import type { ActualTextSource } from "./actualText";
import { imageKind } from "./imagesToPdf";
import type { PdfImage } from "./imagesToPdf";
import { needsRecognition, recognizePage } from "../ocr/ocr";
import { joinBanglaPieces, drawnText } from "./banglaPieces";
import { multiply, readShapes, shownMatrix } from "./pageShapes";
import type { Matrix } from "./pageShapes";
import { eachPage } from "./readPages";
import { findGrids } from "./ruledTables";
import { gridLine, groupLines } from "./textLayout";
import type { TextLine, TextPiece } from "./textLayout";
import { BENGALI, banglaInTypingOrder } from "../scripts";

/** The text of every page, grouped into lines. Tables drawn with lines are one line with rows. */
export async function extractTextLines(
  bytes: Uint8Array,
  onProgress?: (done: number, total: number) => void,
): Promise<TextLine[][]> {
  const loaded = await loadPdf(bytes);
  const actualTexts = new ActualTextReader(bytes);
  try {
    return await eachPage(
      loaded.pdf,
      (page, index) => pageTextLines(page, index, actualTexts),
      onProgress,
    );
  } finally {
    await loaded.destroy();
  }
}

async function pageTextLines(
  page: PDFPageProxy,
  index: number,
  actualTexts: ActualTextSource,
): Promise<TextLine[]> {
  const view = page.getViewport({ scale: 1 });
  const base = shownMatrix(view.transform, view.height);
  const operators = await page.getOperatorList();
  const content = await readTextContent(page, index, actualTexts);
  const pieces: TextPiece[] = [];
  const fontNames = new Set<string>();
  for (const item of content.items) {
    if (!("str" in item) || !item.str) continue;
    if (page.commonObjs.has(item.fontName)) {
      const { name } = page.commonObjs.get(item.fontName) as { name?: string };
      if (name) fontNames.add(name);
    }
    const [, , c, d, e, f] = multiply(base, item.transform as Matrix);
    pieces.push({
      text: item.str,
      x: e,
      y: f,
      width: item.width,
      size: Math.hypot(c, d) || item.height || 10,
    });
  }
  const text = pieces.map((piece) => piece.text).join("");
  if (await needsRecognition(page, text, [...fontNames])) {
    const { lines } = await recognizePage(page);
    if (lines.length > 0) {
      return groupLines(lines.map(({ baseline, ...line }) => ({ ...line, y: baseline })));
    }
  }
  const { segments } = readShapes(operators.fnArray, operators.argsArray as unknown[][], base);
  const joined = joinBanglaPieces(
    pieces,
    drawnText(operators.fnArray, operators.argsArray as unknown[][], base),
    () => true,
    { lines: segments },
  );
  const { grids, rest } = findGrids(segments, joined, view);
  return [...groupLines(rest), ...grids.map(gridLine)].sort((a, b) => b.y - a.y);
}

function canvasToBytes(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Uint8Array>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("The page could not be turned into an image."));
          return;
        }
        void blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject);
      },
      type,
      quality,
    );
  });
}

async function renderPage(page: PDFPageProxy, dpi: number, format: "png" | "jpg") {
  const viewport = page.getViewport({ scale: dpi / 72 });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Images cannot be created on this system.");
  // JPEG has no transparency: start from white paper.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: context, viewport }).promise;
  const bytes = await canvasToBytes(
    canvas,
    format === "png" ? "image/png" : "image/jpeg",
    format === "jpg" ? 0.9 : 1,
  );
  canvas.width = 0;
  canvas.height = 0;
  return bytes;
}

/** One image per page. */
export async function renderPagesToImages(
  bytes: Uint8Array,
  format: "png" | "jpg",
  dpi: number,
  onProgress?: (done: number, total: number) => void,
): Promise<Uint8Array[]> {
  const loaded = await loadPdf(bytes);
  try {
    const images: Uint8Array[] = [];
    for (let number = 1; number <= loaded.pdf.numPages; number += 1) {
      images.push(await renderPage(await loaded.pdf.getPage(number), dpi, format));
      onProgress?.(number, loaded.pdf.numPages);
    }
    return images;
  } finally {
    await loaded.destroy();
  }
}

/**
 * JPEG or PNG bytes for pdf-lib. Other formats the system can display (WebP, GIF, BMP…) are
 * drawn on a canvas and re-encoded as PNG.
 */
export async function toPdfImage(bytes: Uint8Array): Promise<PdfImage> {
  const kind = imageKind(bytes);
  if (kind !== "other") return { bytes, kind };
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes as BlobPart]));
  } catch {
    throw new Error("This image format is not supported.");
  }
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Images cannot be converted on this system.");
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return { bytes: await canvasToBytes(canvas, "image/png", 1), kind: "png" };
}

/**
 * A page's text as pdf.js reads it, with the real letters of complex scripts (from /ActualText)
 * where pdf.js would give the glyphs in drawing order.
 */
export async function readTextContent(
  page: PDFPageProxy,
  index: number,
  actualTexts: ActualTextSource,
): Promise<TextContent> {
  const content = await page.getTextContent();
  if (!content.items.some((item) => "str" in item && needsActualText(item.str))) return content;
  const marked = await page.getTextContent({ includeMarkedContent: true });
  const items = applyActualTexts(marked.items, await actualTexts.page(index));
  // Without /ActualText, some PDFs give Bangla in drawing order: put it back in typing order.
  return {
    ...marked,
    items: items.map((item) =>
      "str" in item && BENGALI.test(item.str)
        ? { ...item, str: banglaInTypingOrder(item.str) }
        : item,
    ),
  };
}
