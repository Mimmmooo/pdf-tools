import type { TextContent } from "pdfjs-dist/types/src/display/api";
import { loadPdf } from "../pdfjs";
import type { PDFPageProxy } from "../pdfjs";
import { ActualTextReader, applyActualTexts, needsActualText } from "./actualText";
import type { ActualTextSource } from "./actualText";
import type { PageImageFormat } from "./formats";
import { encodeBmp, encodeGif, encodeTiff, looksPhotographic } from "./imageEncoders";
import { imageKind } from "./imagesToPdf";
import type { PdfImage } from "./imagesToPdf";
import { needsRecognition, recognizePage } from "../ocr/ocr";
import { hasBrokenBangla } from "../ocr/ocrLines";
import type { OcrLine } from "../ocr/ocrLines";
import { levelled } from "../ocr/turns";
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
  // Bangla from programs that give its joined letters no letters in the PDF is read instead.
  const broken = hasBrokenBangla(pieces.map((piece) => piece.text).join(" "), { inOrder: false });
  if (broken || (await needsRecognition(page, text, [...fontNames]))) {
    const { lines } = await recognizePage(page);
    if (lines.length > 0) {
      const { lines: main, others } = levelled(lines, view);
      const toPiece = ({ text, x, baseline, width, size }: OcrLine) => ({
        text,
        x,
        y: baseline,
        width,
        size,
      });
      // What runs another way than the page does comes after it, each line on its own.
      return [
        ...groupLines(main.map(toPiece)),
        ...others.flatMap((line) => groupLines([toPiece(line)])),
      ];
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
        // Formats the system cannot write silently become PNG.
        if (blob.type !== type) {
          reject(new Error("This picture format does not work on this computer. Choose PNG."));
          return;
        }
        void blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject);
      },
      type,
      quality,
    );
  });
}

/** Whether this system can write WebP pictures (the web view of Macs cannot). */
export function canWriteWebp(): boolean {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  return canvas.toDataURL("image/webp").startsWith("data:image/webp");
}

const WRITERS: Record<
  PageImageFormat,
  (canvas: HTMLCanvasElement, pixels: () => ImageData, dpi: number) => Promise<Uint8Array>
> = {
  png: (canvas) => canvasToBytes(canvas, "image/png", 1),
  jpg: (canvas) => canvasToBytes(canvas, "image/jpeg", 0.9),
  webp: (canvas) => canvasToBytes(canvas, "image/webp", 0.92),
  tiff: (_, pixels, dpi) => encodeTiff(pixels(), dpi),
  bmp: async (_, pixels, dpi) => encodeBmp(pixels(), dpi),
  gif: async (_, pixels) => encodeGif(pixels()),
};

async function drawPage(page: PDFPageProxy, dpi: number) {
  const viewport = page.getViewport({ scale: dpi / 72 });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Images cannot be created on this system.");
  // Not every format has transparency: start from white paper.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: context, viewport }).promise;
  return { canvas, pixels: () => context.getImageData(0, 0, canvas.width, canvas.height) };
}

async function renderPage(page: PDFPageProxy, dpi: number, format: PageImageFormat) {
  const { canvas, pixels } = await drawPage(page, dpi);
  try {
    return await WRITERS[format](canvas, pixels, dpi);
  } finally {
    // Frees its memory right away.
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** How many pages `suggestImageFormat` looks at. */
const SAMPLE_PAGES = 4;

/**
 * The best picture format for a PDF: JPG for photos and scans, where PNG files would be huge,
 * and PNG for text and drawings, which it keeps perfectly sharp.
 */
export async function suggestImageFormat(bytes: Uint8Array): Promise<"png" | "jpg"> {
  const loaded = await loadPdf(bytes);
  try {
    const count = Math.min(SAMPLE_PAGES, loaded.pdf.numPages);
    let photos = 0;
    for (let index = 0; index < count; index += 1) {
      // Spread over the document, so a cover picture does not decide alone.
      const number = 1 + Math.floor((index * loaded.pdf.numPages) / count);
      const { pixels } = await drawPage(await loaded.pdf.getPage(number), 36);
      if (looksPhotographic(pixels())) photos += 1;
    }
    return photos * 2 > count ? "jpg" : "png";
  } finally {
    await loaded.destroy();
  }
}

/** One image per page. */
export async function renderPagesToImages(
  bytes: Uint8Array,
  format: PageImageFormat,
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

/** Whether every pixel is solid; a JPEG cannot keep what shows through. */
function isOpaque({ data }: ImageData): boolean {
  for (let at = 3; at < data.length; at += 4) if (data[at] < 255) return false;
  return true;
}

/** A drawn picture as a file: JPEG for photos, which would be very large as PNG. */
async function pictureFile(canvas: HTMLCanvasElement): Promise<PdfImage> {
  const pixels = canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height);
  if (pixels && isOpaque(pixels) && looksPhotographic(pixels)) {
    return { bytes: await canvasToBytes(canvas, "image/jpeg", 0.95), kind: "jpg" };
  }
  return { bytes: await canvasToBytes(canvas, "image/png", 1), kind: "png" };
}

/**
 * JPEG or PNG bytes for pdf-lib, one for each page of the file. Pictures of all other formats are
 * drawn and written anew.
 */
export async function toPdfImages(bytes: Uint8Array, most = Infinity): Promise<PdfImage[]> {
  const kind = imageKind(bytes);
  if (kind !== "other") return [{ bytes, kind }];
  const { openPicture } = await import("../pictures/openPicture");
  const images: PdfImage[] = [];
  for await (const canvas of openPicture(bytes)) {
    images.push(await pictureFile(canvas));
    // Gives the memory back at once, which some web views only do much later.
    canvas.width = canvas.height = 0;
    if (images.length >= most) break;
  }
  return images;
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
