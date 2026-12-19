import { loadPdf, pdfjsLib } from "../pdfjs";
import type { PDFPageProxy } from "../pdfjs";
import { ActualTextReader } from "./actualText";
import { measureInk } from "../measureText";
import { needsRecognition, recognizePage } from "../ocr/ocr";
import { withFittedSizes } from "../ocr/ocrLines";
import { BENGALI } from "../scripts";
import { ensureWebFontsFor } from "../systemFonts";
import { joinBanglaPieces, drawnText } from "./banglaPieces";
import {
  findDrawings,
  findFormulas,
  flattenFractions,
  isMathFont,
  levelledBaseline,
  withoutAreas,
} from "./pageFigures";
import { IDENTITY, apply, multiply, operationColor, readShapes, shownMatrix } from "./pageShapes";
import type { Matrix } from "./pageShapes";
import { readTextContent } from "./pdfExport";
import { eachPage } from "./readPages";
import { findGrids } from "./ruledTables";
import { cleanFontName, isBoldName, isItalicName, markDecorations } from "./wordLayout";
import type { PageContent, PageFill, PageImage, StyledPiece } from "./wordLayout";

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
    else if (fn === OPS.setFillRGBColor) colour = operationColor(args) ?? colour;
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
function imageBoxes(fnArray: number[], argsArray: unknown[][], base: Matrix): Box[] {
  const OPS = pdfjsLib.OPS;
  const stack: Matrix[] = [];
  let ctm = base;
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
  /** From the page's own units to where things are shown. */
  base: Matrix = IDENTITY,
): PageFill[] {
  const OPS = pdfjsLib.OPS;
  const stack: Array<{ ctm: Matrix; color: string }> = [];
  let ctm = base;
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
        color = operationColor(args) ?? color;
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

/** Crop pictures out of a rendering of the page. Formulas and drawings are kept sharper. */
async function cropImages(
  page: PDFPageProxy,
  boxes: Box[],
  type: "image/jpeg" | "image/png" = "image/jpeg",
): Promise<PageImage[]> {
  if (boxes.length === 0) return [];
  const scale = type === "image/png" ? 3 : 2;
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
    const left = Math.max(0, Math.floor(box.x * scale));
    const top = Math.max(0, Math.floor(viewport.height - (box.y + box.height) * scale));
    const width = Math.min(canvas.width - left, Math.ceil(box.width * scale));
    const height = Math.min(canvas.height - top, Math.ceil(box.height * scale));
    if (width < 4 || height < 4) continue;
    const crop = document.createElement("canvas");
    crop.width = width;
    crop.height = height;
    crop.getContext("2d")?.drawImage(canvas, left, top, width, height, 0, 0, width, height);
    images.push({ src: crop.toDataURL(type, 0.9), ...box });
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

/** Text read from the page's picture, for pages whose letters are only shapes. */
async function recognizedContent(page: PDFPageProxy): Promise<PageContent> {
  const { width, height } = page.getViewport({ scale: 1 });
  const { lines, pictures } = await recognizePage(page);
  await Promise.all([
    ensureWebFontsFor("ক", { font: "serif" }),
    ensureWebFontsFor("a", { font: "serif" }),
  ]);
  const pieces = withFittedSizes(lines, (text) => measureInk(text, "serif")).map(
    (line): StyledPiece => ({
      text: line.text,
      x: line.x,
      y: line.baseline,
      width: line.width,
      size: line.size,
      // The Bangla font of Windows and Office; other systems use their own for it.
      font: BENGALI.test(line.text) ? "Nirmala UI" : "Times New Roman",
      bold: false,
      italic: false,
      color: line.color && !isNearBlack(line.color) ? line.color : "#000000",
    }),
  );
  const boxes = pictures
    .map(([x1, y1, x2, y2]) => ({ x: x1, y: y1, width: x2 - x1, height: y2 - y1 }))
    .filter((box) => box.width * box.height < width * height * 0.85 || pieces.length === 0);
  return { width, height, pieces, images: await cropImages(page, boxes) };
}

const isNearBlack = (color: string) =>
  [1, 3, 5].every((at) => Number.parseInt(color.slice(at, at + 2), 16) < 72);

async function readPage(
  page: PDFPageProxy,
  index: number,
  actualTexts: ActualTextReader,
): Promise<PageContent> {
  const view = page.getViewport({ scale: 1 });
  // Work with the page as it is shown: pages may be saved sideways or not start at 0, 0.
  const base = shownMatrix(view.transform, view.height);
  // Building the drawing operations also loads the page's fonts, which hold their names.
  const operators = await page.getOperatorList();
  const argsArray = operators.argsArray as unknown[][];
  const content = await readTextContent(page, index, actualTexts);

  const fontNames = new Set<string>();
  let pieces: StyledPiece[] = [];
  for (const item of content.items) {
    if (!("str" in item) || !item.str) continue;
    let font: FontInfo | undefined;
    try {
      if (page.commonObjs.has(item.fontName)) {
        font = page.commonObjs.get(item.fontName) as FontInfo;
      }
    } catch {
      font = undefined;
    }
    if (font?.name) fontNames.add(font.name);
    const [a, b, c, d, e, f] = multiply(base, item.transform as Matrix);
    // Text that still runs up or down the page cannot flow in a paragraph; it is left out.
    if (Math.abs(b) > Math.abs(a) * 0.05 || Math.abs(c) > Math.abs(d) * 0.4 || a <= 0) continue;
    const family = content.styles[item.fontName]?.fontFamily ?? "sans-serif";
    const generic = /mono/i.test(family) ? "mono" : /sans/i.test(family) ? "sans" : "serif";
    pieces.push({
      text: item.str,
      x: e,
      y: levelledBaseline(item.str, font?.name, f, Math.abs(d)),
      width: item.width,
      size: Math.round(Math.abs(d) * 2) / 2 || 11,
      font: cleanFontName(font?.name, generic),
      bold: Boolean(font?.bold) || isBoldName(font?.name),
      italic: Boolean(font?.italic) || isItalicName(font?.name),
      ...(isMathFont(font?.name) && { math: true }),
    });
  }
  const text = pieces.map((piece) => piece.text).join("");
  if (await needsRecognition(page, text, [...fontNames])) {
    const recognized = await recognizedContent(page);
    if (recognized.pieces.length > 0 || pieces.length === 0) return recognized;
  }

  colourText(pieces, characterColours(operators.fnArray, argsArray));
  const { segments, shapes } = readShapes(operators.fnArray, argsArray, base);
  pieces = joinBanglaPieces(
    pieces,
    drawnText(operators.fnArray, argsArray, base),
    (a, b) => a.font === b.font && a.bold === b.bold && a.italic === b.italic,
    { lines: segments },
  );

  const pageArea = view.width * view.height;
  const pictures = imageBoxes(operators.fnArray, argsArray, base).filter(
    (box) =>
      box.width >= 16 &&
      box.height >= 16 &&
      // A picture that covers the page behind text is a background; keep it only for
      // pages that are just a picture (scans).
      (pieces.length === 0 || box.width * box.height < pageArea * 0.85),
  );
  const rules: PageFill[] = [];
  const fills = fillBoxes(operators.fnArray, argsArray, rules, base);
  const { grids } = findGrids(segments, pieces, view);
  const tables = grids.map(({ xs, ys }) => ({
    x: xs[0],
    y: ys.at(-1)!,
    width: xs.at(-1)! - xs[0],
    height: ys[0] - ys.at(-1)!,
  }));
  // Formulas in tables stay text: a picture would not fit its cell.
  const outside = withoutAreas(pieces, tables);
  const drawings = findDrawings(shapes, outside, tables, view);
  const formulas = findFormulas(withoutAreas(outside, drawings), rules);
  const areas = [...drawings, ...formulas];
  const { pieces: kept, bars } = flattenFractions(withoutAreas(pieces, areas), rules);
  const covered = (box: Box) =>
    drawings.some(
      (area) =>
        box.x >= area.x - 2 &&
        box.y >= area.y - 2 &&
        box.x + box.width <= area.x + area.width + 2 &&
        box.y + box.height <= area.y + area.height + 2,
    );
  const images = [
    ...(await cropImages(
      page,
      pictures.filter((box) => !covered(box)),
    )),
    ...(await cropImages(page, areas, "image/png")),
  ];
  markDecorations(kept, bars);
  return { width: view.width, height: view.height, pieces: kept, images, fills, segments };
}

/** Read text with fonts and styles, tables and pictures, from every page. */
export async function readPagesForWord(
  bytes: Uint8Array,
  onProgress?: (done: number, total: number) => void,
): Promise<PageContent[]> {
  const loaded = await loadPdf(bytes);
  const actualTexts = new ActualTextReader(bytes);
  try {
    return await eachPage(
      loaded.pdf,
      (page, index) => readPage(page, index, actualTexts),
      onProgress,
    );
  } finally {
    await loaded.destroy();
  }
}
