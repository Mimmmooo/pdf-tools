import { loadPdf, pdfjsLib } from "../pdfjs";
import type { PDFPageProxy } from "../pdfjs";
import { ActualTextReader } from "./actualText";
import { readTextContent } from "./pdfExport";
import { cleanFontName, isBoldName, isItalicName, markDecorations } from "./wordLayout";
import type { PageContent, PageFill, PageImage, StyledPiece } from "./wordLayout";

type Matrix = [number, number, number, number, number, number];

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

const apply = (m: Matrix, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];

const hex = (value: number) =>
  Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, "0");

/** The fill colour argument of a pdf.js colour operation as #rrggbb. */
function fillColor(args: unknown[]): string | undefined {
  if (typeof args[0] === "string" && /^#[0-9a-f]{6}$/i.test(args[0])) return args[0].toLowerCase();
  if (args.length >= 3 && args.slice(0, 3).every((value) => typeof value === "number")) {
    return `#${hex(args[0] as number)}${hex(args[1] as number)}${hex(args[2] as number)}`;
  }
  return undefined;
}

/**
 * The colour of each drawn character, in drawing order. Text content does not include colour,
 * so it is matched back to the text afterwards (see colourText).
 */
function characterColours(fnArray: number[], argsArray: unknown[][]): Array<[string, string]> {
  const OPS = pdfjsLib.OPS;
  const stack: string[] = [];
  let colour = "#000000";
  const characters: Array<[string, string]> = [];
  fnArray.forEach((fn, index) => {
    const args = argsArray[index] ?? [];
    if (fn === OPS.save) stack.push(colour);
    else if (fn === OPS.restore) colour = stack.pop() ?? colour;
    else if (fn === OPS.setFillRGBColor) colour = fillColor(args) ?? colour;
    else if (fn === OPS.showText || fn === OPS.showSpacedText) {
      const glyphs = (args[0] ?? []) as unknown[];
      for (const glyph of glyphs) {
        const unicode = (glyph as { unicode?: string } | null)?.unicode;
        if (typeof unicode === "string") {
          for (const character of unicode) characters.push([character, colour]);
        }
      }
    }
  });
  return characters;
}

/** Give each text piece the colour of its characters, matching them in drawing order. */
function colourText(pieces: StyledPiece[], characters: Array<[string, string]>) {
  let position = 0;
  for (const piece of pieces) {
    const first = [...piece.text].find((character) => character.trim());
    if (!first) continue;
    // Look ahead a little for the piece's first visible character.
    for (let look = position; look < Math.min(characters.length, position + 400); look += 1) {
      if (characters[look][0] === first) {
        piece.color = characters[look][1];
        position = look + piece.text.replace(/\s/g, "").length;
        break;
      }
    }
  }
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where the page's pictures are drawn, in PDF units, from its drawing operations. */
function imageBoxes(fnArray: number[], argsArray: unknown[][]): Box[] {
  const OPS = pdfjsLib.OPS;
  const stack: Matrix[] = [];
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  const boxes: Box[] = [];
  fnArray.forEach((fn, index) => {
    const args = argsArray[index] ?? [];
    switch (fn) {
      case OPS.save:
        stack.push(ctm);
        break;
      case OPS.restore:
        ctm = stack.pop() ?? ctm;
        break;
      case OPS.transform:
        ctm = multiply(ctm, args as unknown as Matrix);
        break;
      case OPS.paintFormXObjectBegin: {
        stack.push(ctm);
        const matrix = args[0] as Matrix | null;
        if (Array.isArray(matrix) && matrix.length === 6) ctm = multiply(ctm, matrix);
        break;
      }
      case OPS.paintFormXObjectEnd:
        ctm = stack.pop() ?? ctm;
        break;
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject:
      case OPS.paintImageXObjectRepeat: {
        const corners = [apply(ctm, 0, 0), apply(ctm, 1, 0), apply(ctm, 0, 1), apply(ctm, 1, 1)];
        const xs = corners.map(([x]) => x);
        const ys = corners.map(([, y]) => y);
        const x = Math.min(...xs);
        const y = Math.min(...ys);
        boxes.push({ x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y });
        break;
      }
      default:
        break;
    }
  });
  return boxes;
}

/**
 * Filled rectangles and box-shaped paths, with their colours: page backgrounds and the coloured
 * boxes slides and reports put behind text. Uses pdf.js 4's operator list, where a path is built
 * by `constructPath` ([ops, coordinates, bounds]) and painted by a separate fill operation.
 */
export function fillBoxes(
  fnArray: number[],
  argsArray: unknown[][],
  /** Collects thin horizontal bars and lines (underlines, strikethroughs) when given. */
  rules?: PageFill[],
): PageFill[] {
  const OPS = pdfjsLib.OPS;
  const stack: Array<{ ctm: Matrix; color: string }> = [];
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  let color = "#000000";
  let pending: Box[] = [];
  /** A straight horizontal line in the current path, for strokes. */
  let pendingLine: Box | null = null;
  const fills: PageFill[] = [];
  const fillOps = new Set<number>(
    [
      OPS.fill,
      OPS.eoFill,
      OPS.fillStroke,
      OPS.eoFillStroke,
      OPS.closeFillStroke,
      OPS.closeEOFillStroke,
    ].filter((op): op is number => typeof op === "number"),
  );

  const toPage = (x: number, y: number, width: number, height: number): Box => {
    const corners = [
      apply(ctm, x, y),
      apply(ctm, x + width, y),
      apply(ctm, x, y + height),
      apply(ctm, x + width, y + height),
    ];
    const xs = corners.map(([cx]) => cx);
    const ys = corners.map(([, cy]) => cy);
    const left = Math.min(...xs);
    const bottom = Math.min(...ys);
    return { x: left, y: bottom, width: Math.max(...xs) - left, height: Math.max(...ys) - bottom };
  };

  fnArray.forEach((fn, index) => {
    const args = argsArray[index] ?? [];
    switch (fn) {
      case OPS.save:
        stack.push({ ctm, color });
        break;
      case OPS.restore: {
        const state = stack.pop();
        if (state) ({ ctm, color } = state);
        break;
      }
      case OPS.transform:
        ctm = multiply(ctm, args as unknown as Matrix);
        break;
      case OPS.paintFormXObjectBegin: {
        stack.push({ ctm, color });
        const matrix = args[0] as Matrix | null;
        if (Array.isArray(matrix) && matrix.length === 6) ctm = multiply(ctm, matrix);
        break;
      }
      case OPS.paintFormXObjectEnd: {
        const state = stack.pop();
        if (state) ({ ctm, color } = state);
        break;
      }
      case OPS.setFillRGBColor:
        color = fillColor(args) ?? color;
        break;
      case OPS.constructPath: {
        const ops = args[0];
        const coords = args[1];
        if (
          !Array.isArray(ops) ||
          !coords ||
          typeof (coords as ArrayLike<number>).length !== "number"
        ) {
          pending = [];
          pendingLine = null;
          break;
        }
        const values = Array.from(coords as ArrayLike<number>);
        let cursor = 0;
        const rects: Box[] = [];
        const points: Array<[number, number]> = [];
        let other = false;
        for (const op of ops as number[]) {
          if (op === OPS.rectangle) {
            const [x, y, width, height] = values.slice(cursor, cursor + 4);
            rects.push(
              toPage(
                Math.min(x, x + width),
                Math.min(y, y + height),
                Math.abs(width),
                Math.abs(height),
              ),
            );
            cursor += 4;
          } else if (op === OPS.moveTo || op === OPS.lineTo) {
            points.push([values[cursor], values[cursor + 1]]);
            cursor += 2;
          } else if (op === OPS.curveTo) {
            cursor += 6;
            other = true;
          } else if (op === OPS.curveTo2 || op === OPS.curveTo3) {
            cursor += 4;
            other = true;
          } else if (op !== OPS.closePath) {
            other = true;
          }
        }
        // A closed four-sided path drawn with lines is a box too (common in exported slides).
        if (!other && points.length >= 4 && points.length <= 5) {
          const xs = points.map(([x]) => x);
          const ys = points.map(([, y]) => y);
          const axisAligned = points.every(
            ([x, y]) =>
              (Math.abs(x - Math.min(...xs)) < 0.5 || Math.abs(x - Math.max(...xs)) < 0.5) &&
              (Math.abs(y - Math.min(...ys)) < 0.5 || Math.abs(y - Math.max(...ys)) < 0.5),
          );
          if (axisAligned) {
            const left = Math.min(...xs);
            const bottom = Math.min(...ys);
            rects.push(toPage(left, bottom, Math.max(...xs) - left, Math.max(...ys) - bottom));
          }
        }
        pending = rects;
        pendingLine = null;
        if (!other && rects.length === 0 && points.length === 2) {
          const [[ax, ay], [bx, by]] = points.map(([x, y]) => apply(ctm, x, y));
          if (Math.abs(ay - by) < 0.5 && Math.abs(ax - bx) >= 3) {
            pendingLine = { x: Math.min(ax, bx), y: ay, width: Math.abs(ax - bx), height: 0 };
          }
        }
        break;
      }
      default:
        if (fillOps.has(fn)) {
          for (const rect of pending) {
            if (rect.width >= 4 && rect.height >= 4) fills.push({ ...rect, color });
            else if (rules && rect.height < 4 && rect.width >= 3) rules.push({ ...rect, color });
          }
          pending = [];
          pendingLine = null;
        } else if (fn === OPS.stroke || fn === OPS.closeStroke || fn === OPS.endPath) {
          if (rules && pendingLine && fn !== OPS.endPath) rules.push({ ...pendingLine, color });
          pending = [];
          pendingLine = null;
        }
        break;
    }
  });
  return fills;
}

/** Crop the pictures out of a rendering of the page. */
async function cropImages(page: PDFPageProxy, boxes: Box[]): Promise<PageImage[]> {
  if (boxes.length === 0) return [];
  const scale = 2;
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const context = canvas.getContext("2d");
  if (!context) return [];
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: context, viewport }).promise;

  const images: PageImage[] = [];
  for (const box of boxes) {
    const [ax, ay] = viewport.convertToViewportPoint(box.x, box.y);
    const [bx, by] = viewport.convertToViewportPoint(box.x + box.width, box.y + box.height);
    const left = Math.max(0, Math.floor(Math.min(ax, bx)));
    const top = Math.max(0, Math.floor(Math.min(ay, by)));
    const width = Math.min(canvas.width - left, Math.ceil(Math.abs(bx - ax)));
    const height = Math.min(canvas.height - top, Math.ceil(Math.abs(by - ay)));
    if (width < 4 || height < 4) continue;
    const crop = document.createElement("canvas");
    crop.width = width;
    crop.height = height;
    crop.getContext("2d")?.drawImage(canvas, left, top, width, height, 0, 0, width, height);
    images.push({ src: crop.toDataURL("image/jpeg", 0.9), ...box });
    crop.width = 0;
  }
  canvas.width = 0;
  return images;
}

interface FontInfo {
  name?: string;
  bold?: boolean;
  italic?: boolean;
}

/** Read text with fonts and styles, and pictures, from every page. */
export async function readPagesForWord(
  bytes: Uint8Array,
  onProgress?: (done: number, total: number) => void,
): Promise<PageContent[]> {
  const loaded = await loadPdf(bytes);
  const actualTexts = new ActualTextReader(bytes);
  try {
    const pages: PageContent[] = [];
    for (let number = 1; number <= loaded.pdf.numPages; number += 1) {
      const page = await loaded.pdf.getPage(number);
      const view = page.getViewport({ scale: 1 });
      // Measure from the page's own corner (some PDFs do not start at 0, 0).
      const [originX, originY] = page.view;
      // Building the drawing operations also loads the page's fonts, which hold their names.
      const operators = await page.getOperatorList();
      const content = await readTextContent(page, number - 1, actualTexts);

      const pieces: StyledPiece[] = [];
      for (const item of content.items) {
        if (!("str" in item) || !item.str) continue;
        const [a, b, c, d, e, f] = item.transform as number[];
        // Rotated text cannot flow in a paragraph; it is left out.
        if (Math.abs(b) > 0.01 || Math.abs(c) > 0.01 || a <= 0) continue;
        let font: FontInfo | undefined;
        try {
          if (page.commonObjs.has(item.fontName)) {
            font = page.commonObjs.get(item.fontName) as FontInfo;
          }
        } catch {
          font = undefined;
        }
        const family = content.styles[item.fontName]?.fontFamily ?? "sans-serif";
        const generic = /mono/i.test(family) ? "mono" : /sans/i.test(family) ? "sans" : "serif";
        pieces.push({
          text: item.str,
          x: e - originX,
          y: f - originY,
          width: item.width,
          size: Math.round(Math.abs(d) * 2) / 2 || 11,
          font: cleanFontName(font?.name, generic),
          bold: Boolean(font?.bold) || isBoldName(font?.name),
          italic: Boolean(font?.italic) || isItalicName(font?.name),
        });
      }

      colourText(pieces, characterColours(operators.fnArray, operators.argsArray as unknown[][]));

      const pageArea = view.width * view.height;
      const boxes = imageBoxes(operators.fnArray, operators.argsArray as unknown[][]).filter(
        (box) =>
          box.width >= 16 &&
          box.height >= 16 &&
          // A picture that covers the page behind text is a background; keep it only for
          // pages that are just a picture (scans).
          (pieces.length === 0 || box.width * box.height < pageArea * 0.85),
      );
      const images = await cropImages(page, boxes);
      const rules: PageFill[] = [];
      const fills = fillBoxes(operators.fnArray, operators.argsArray as unknown[][], rules);
      markDecorations(
        pieces,
        rules.map((rule) => ({ ...rule, x: rule.x - originX, y: rule.y - originY })),
      );
      pages.push({
        width: view.width,
        height: view.height,
        pieces,
        images: images.map((image) => ({ ...image, x: image.x - originX, y: image.y - originY })),
        fills: fills.map((fill) => ({ ...fill, x: fill.x - originX, y: fill.y - originY })),
      });
      onProgress?.(number, loaded.pdf.numPages);
    }
    return pages;
  } finally {
    await loaded.destroy();
  }
}
