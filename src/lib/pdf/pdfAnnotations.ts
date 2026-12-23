// fontkit's Bangla (and other Indian script) shaper needs this generator helper, which its
// build expects as a global. Without it, writing Bangla text throws.
import "regenerator-runtime/runtime.js";
import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFOperator,
  PDFOperatorNames,
  PDFRef,
  PDFString,
  StandardFonts,
  beginText,
  clip,
  concatTransformationMatrix,
  drawObject,
  endPath,
  endText,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  setCharacterSpacing,
  setFillingRgbColor,
  setGraphicsState,
  showText,
  setFontAndSize,
  setTextMatrix,
} from "pdf-lib";
import type { PDFDocument, PDFFont, PDFImage, PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { fixFontkit } from "./fontkitFix";
import { shapeText, shapedOperators } from "./shapedText";
import type { Shaped } from "./shapedText";
import {
  arrowHead,
  editLayout,
  editLines,
  fitScale,
  fontFileKey,
  hexToRgb,
  lineBaseline,
  NOTE_SIZE,
  normalizeBox,
  padBox,
  pageCover,
  textFormat,
  textLines,
  unionBoxes,
  uprightMatrix,
} from "../annotations";
import type {
  Annotation,
  Box,
  EquationAnnotation,
  FontFamily,
  FontFiles,
  ImageAnnotation,
  InkAnnotation,
  MarkupAnnotation,
  NoteAnnotation,
  PageCoverPart,
  ShapeAnnotation,
  TextAnnotation,
  TextEditAnnotation,
  TextFormat,
} from "../annotations";
import { COVER_MARK } from "./coverMark";
import { removeInvisibleText } from "./hiddenText";
import { loadSource } from "./pdfOperations";
import {
  BENGALI,
  JOINS_PREVIOUS,
  MATH,
  MATH_FAMILY,
  NEEDS_SHAPING,
  bengaliFamily,
  unicodeFamily,
} from "../scripts";

/** Opacity of highlights, drawn with the Multiply blend mode so text stays readable. */
const HIGHLIGHT_OPACITY = 0.5;

const fmt = (value: number) => {
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? "0" : String(rounded);
};
const nums = (...values: number[]) => values.map(fmt).join(" ");

/** The PDF standard font for a family and style (the 12 fonts every PDF viewer has). */
export function standardFontName(family: FontFamily, bold = false, italic = false): StandardFonts {
  const fonts: Record<FontFamily, [StandardFonts, StandardFonts, StandardFonts, StandardFonts]> = {
    sans: [
      StandardFonts.Helvetica,
      StandardFonts.HelveticaBold,
      StandardFonts.HelveticaOblique,
      StandardFonts.HelveticaBoldOblique,
    ],
    serif: [
      StandardFonts.TimesRoman,
      StandardFonts.TimesRomanBold,
      StandardFonts.TimesRomanItalic,
      StandardFonts.TimesRomanBoldItalic,
    ],
    mono: [
      StandardFonts.Courier,
      StandardFonts.CourierBold,
      StandardFonts.CourierOblique,
      StandardFonts.CourierBoldOblique,
    ],
  };
  return fonts[family][(bold ? 1 : 0) + (italic ? 2 : 0)];
}

/** A piece of a line of text in one font. */
export interface FontPart {
  text: string;
  font: PDFFont;
  /** Letters that change shape and order (Bangla): written with their real text as well. */
  shaped: boolean;
}

/** Whether a font can draw a character. */
export function fontHas(font: PDFFont, char: string): boolean {
  const glyphs = (font as unknown as { embedder?: { font?: { hasGlyphForCodePoint?: unknown } } })
    .embedder?.font;
  const code = char.codePointAt(0) ?? 0;
  if (glyphs && typeof glyphs.hasGlyphForCodePoint === "function") {
    return (glyphs.hasGlyphForCodePoint as (code: number) => boolean).call(glyphs, code);
  }
  try {
    font.encodeText(char);
    return true;
  } catch {
    return false;
  }
}

/**
 * Split text into pieces by font: each letter in the first of the fonts that has it. The first
 * font is the format's own; the others stand in for letters it lacks (Bangla, Greek, signs).
 * Vowel signs, joiners and spaces stay with the letters before them, so words are shaped whole.
 */
export function splitByFont(text: string, fonts: Array<PDFFont | null>): FontPart[] {
  const usable = fonts.filter((font): font is PDFFont => font !== null);
  const parts: FontPart[] = [];
  for (const char of text) {
    const current = parts[parts.length - 1];
    const font =
      current && JOINS_PREVIOUS.test(char) && fontHas(current.font, char)
        ? current.font
        : (usable.find((candidate) => fontHas(candidate, char)) ?? usable[0]);
    if (current && current.font === font) current.text += char;
    else parts.push({ text: char, font, shaped: false });
  }
  for (const part of parts) {
    part.text = encodableText(part.font, part.text);
    part.shaped = NEEDS_SHAPING.test(part.text);
  }
  return parts;
}

/** Width of pieces of text, with extra space after each character. */
export function partsWidth(parts: FontPart[], size: number, spacing = 0): number {
  return parts.reduce((total, part) => {
    const shaped = part.shaped ? shapeText(part.font, part.text, size) : null;
    if (shaped) return total + shaped.width + spacing * shaped.count;
    return total + part.font.widthOfTextAtSize(part.text, size) + spacing * [...part.text].length;
  }, 0);
}

/** The font settings of a piece of text. */
export type FontChoice = Pick<TextFormat, "font" | "fontFace" | "bold" | "italic"> &
  Partial<Pick<TextFormat, "fallbackFace">>;

/** Fonts embedded in one document, from supplied files or the standard fonts. */
export class FontCache {
  private fonts = new Map<string, PDFFont>();
  private fontkitReady = false;
  constructor(
    private doc: PDFDocument,
    private files: FontFiles = {},
  ) {}

  async get(family: FontFamily, bold = false, italic = false): Promise<PDFFont> {
    const name = standardFontName(family, bold, italic);
    let font = this.fonts.get(name);
    if (!font) {
      font = await this.doc.embedFont(name);
      this.fonts.set(name, font);
    }
    return font;
  }

  /**
   * A supplied font file, embedded once. Only the letters used are embedded (a "subset"): that
   * is also what makes Bangla come out right, since the whole-font writer loses the widths of
   * the joined letter forms.
   */
  private async file(key: string, subset: boolean): Promise<PDFFont | null> {
    const file = this.files[key];
    if (!file) return null;
    const cacheKey = `${key}|${subset ? "subset" : "whole"}`;
    let font = this.fonts.get(cacheKey);
    if (!font) {
      if (!this.fontkitReady) {
        this.doc.registerFontkit(fontkit);
        this.fontkitReady = true;
      }
      try {
        font = await this.doc.embedFont(file.bytes, { subset });
        fixFontkit(font);
        this.fonts.set(cacheKey, font);
      } catch {
        // A font pdf-lib cannot read falls back to the standard font.
        return null;
      }
    }
    return font;
  }

  /** The installed font of the format when its file was supplied, else the standard font. */
  async forFormat(format: FontChoice, shaped = false): Promise<PDFFont> {
    if (format.fontFace) {
      const key = fontFileKey(format.fontFace, format.bold, format.italic);
      const font = await this.file(key, shaped || (this.files[key]?.subset ?? true));
      if (font) return font;
    }
    return this.get(format.font, format.bold, format.italic);
  }

  /** The fonts for {@link splitByFont}: the format's own, then those for letters it lacks. */
  async forText(format: FontChoice, text: string): Promise<Array<PDFFont | null>> {
    const shaped = NEEDS_SHAPING.test(text);
    const bundled = (family: string) =>
      this.file(fontFileKey(family, format.bold, format.italic), true);
    const own = await this.forFormat(format, shaped);
    // A font from a PDF may lack even the space, which would then be drawn as an empty box.
    const lacksLetters = [...text].some(
      (char) => (char === " " || !/\s/.test(char)) && !fontHas(own, char),
    );
    return [
      own,
      // A font taken from the PDF holds only the letters used in it; its full look-alike (or the
      // standard font) has the rest. It is only put into the file when it is needed.
      ...(format.fontFace && lacksLetters
        ? [await this.forFormat({ ...format, fontFace: format.fallbackFace ?? null }, shaped)]
        : []),
      BENGALI.test(text) ? await bundled(bengaliFamily(format.font)) : null,
      await bundled(unicodeFamily(format.font)),
      MATH.test(text)
        ? await this.file(fontFileKey(MATH_FAMILY, format.bold, format.italic), true)
        : null,
    ];
  }
}

/** Underline and strikethrough lines for one line of text, as [x1, x2, y, thickness]. */
export function decorationLines(
  format: Pick<TextFormat, "underline" | "strike">,
  x: number,
  baseline: number,
  width: number,
  size: number,
): Array<[number, number, number, number]> {
  const thickness = Math.max(0.5, size * 0.06);
  const lines: Array<[number, number, number, number]> = [];
  if (format.underline) lines.push([x, x + width, baseline - size * 0.12, thickness]);
  if (format.strike) lines.push([x, x + width, baseline + size * 0.3, thickness]);
  return lines;
}

/** Horizontal offset of a line inside a text box of `boxWidth`. */
export function alignOffset(align: TextFormat["align"], boxWidth: number, lineWidth: number) {
  if (align === "center") return (boxWidth - lineWidth) / 2;
  if (align === "right") return boxWidth - lineWidth;
  return 0;
}

/**
 * Replace characters the standard PDF fonts cannot draw (they cover Western European
 * text only) with "?", so saving never fails on them.
 */
export function encodableText(font: PDFFont, text: string): string {
  // Embedded fonts can encode anything but draw an empty box for characters they lack.
  const glyphs = (font as unknown as { embedder?: { font?: { hasGlyphForCodePoint?: unknown } } })
    .embedder?.font;
  if (glyphs && typeof glyphs.hasGlyphForCodePoint === "function") {
    const has = glyphs.hasGlyphForCodePoint as (codePoint: number) => boolean;
    return [...text]
      .map((char) => (/\s/.test(char) || has.call(glyphs, char.codePointAt(0) ?? 0) ? char : "?"))
      .join("");
  }
  let result = "";
  for (const char of text) {
    try {
      font.encodeText(char);
      result += char;
    } catch {
      result += "?";
    }
  }
  return result;
}

/** A dictionary literal as pdf-lib's `context.obj` accepts it. */
type DictLiteral = Parameters<PDFDocument["context"]["stream"]>[1] & object;

interface Built {
  subtype: string;
  rect: Box;
  appearance: string;
  resources?: DictLiteral;
  extra: DictLiteral;
}

function markup(annotation: MarkupAnnotation): Built {
  const [r, g, b] = hexToRgb(annotation.color);
  const quads: number[] = [];
  let appearance = "";
  for (const [x1, y1, x2, y2] of annotation.rects) {
    quads.push(x1, y2, x2, y2, x1, y1, x2, y1);
    const height = y2 - y1;
    if (annotation.kind === "highlight") {
      appearance += `${nums(x1, y1, x2 - x1, height)} re f\n`;
    } else {
      const thickness = Math.max(0.6, height * 0.07);
      const y = annotation.kind === "underline" ? y1 + thickness : y1 + height * 0.45;
      appearance += `${fmt(thickness)} w ${nums(x1, y)} m ${nums(x2, y)} l S\n`;
    }
  }
  const color =
    annotation.kind === "highlight" ? `/GS0 gs ${nums(r, g, b)} rg\n` : `${nums(r, g, b)} RG\n`;
  return {
    subtype:
      annotation.kind === "highlight"
        ? "Highlight"
        : annotation.kind === "underline"
          ? "Underline"
          : "StrikeOut",
    rect: padBox(unionBoxes(annotation.rects), 1),
    appearance: color + appearance,
    resources:
      annotation.kind === "highlight"
        ? {
            ExtGState: {
              GS0: {
                Type: "ExtGState",
                BM: "Multiply",
                ca: HIGHLIGHT_OPACITY,
                CA: HIGHLIGHT_OPACITY,
              },
            },
          }
        : undefined,
    extra: {
      QuadPoints: quads,
      ...(annotation.kind === "highlight" ? { CA: HIGHLIGHT_OPACITY } : {}),
    },
  };
}

function ink(annotation: InkAnnotation): Built {
  const [r, g, b] = hexToRgb(annotation.color);
  let path = "";
  const boxes: Box[] = [];
  for (const stroke of annotation.strokes) {
    if (stroke.length < 2) continue;
    path += `${nums(stroke[0], stroke[1])} m\n`;
    // A single point is drawn as a dot (a zero-length line with round caps).
    if (stroke.length === 2) path += `${nums(stroke[0], stroke[1])} l\n`;
    for (let index = 2; index + 1 < stroke.length; index += 2) {
      path += `${nums(stroke[index], stroke[index + 1])} l\n`;
    }
    for (let index = 0; index + 1 < stroke.length; index += 2) {
      boxes.push([stroke[index], stroke[index + 1], stroke[index], stroke[index + 1]]);
    }
  }
  return {
    subtype: "Ink",
    rect: padBox(unionBoxes(boxes), annotation.width / 2 + 1),
    appearance: `1 J 1 j ${fmt(annotation.width)} w ${nums(r, g, b)} RG\n${path}S\n`,
    extra: {
      InkList: annotation.strokes.filter((stroke) => stroke.length >= 2),
      BS: { W: annotation.width },
    },
  };
}

/** Bezier approximation of an ellipse inside the box. */
function ellipsePath([x1, y1, x2, y2]: Box): string {
  const k = 0.5522847498;
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const rx = (x2 - x1) / 2;
  const ry = (y2 - y1) / 2;
  return [
    `${nums(cx + rx, cy)} m`,
    `${nums(cx + rx, cy + k * ry, cx + k * rx, cy + ry, cx, cy + ry)} c`,
    `${nums(cx - k * rx, cy + ry, cx - rx, cy + k * ry, cx - rx, cy)} c`,
    `${nums(cx - rx, cy - k * ry, cx - k * rx, cy - ry, cx, cy - ry)} c`,
    `${nums(cx + k * rx, cy - ry, cx + rx, cy - k * ry, cx + rx, cy)} c`,
    "h S",
  ].join("\n");
}

function shape(annotation: ShapeAnnotation): Built {
  const [r, g, b] = hexToRgb(annotation.color);
  const w = annotation.width;
  const style = `1 J 1 j ${fmt(w)} w ${nums(r, g, b)} RG\n`;
  const { from, to } = annotation;

  if (annotation.kind === "rectangle" || annotation.kind === "ellipse") {
    const box = normalizeBox(from[0], from[1], to[0], to[1]);
    const rect = padBox(box, w / 2 + 1);
    const appearance =
      annotation.kind === "rectangle"
        ? `${nums(box[0], box[1], box[2] - box[0], box[3] - box[1])} re S\n`
        : `${ellipsePath(box)}\n`;
    return {
      subtype: annotation.kind === "rectangle" ? "Square" : "Circle",
      rect,
      appearance: style + appearance,
      extra: { BS: { W: w } },
    };
  }

  let appearance = `${nums(from[0], from[1])} m ${nums(to[0], to[1])} l S\n`;
  const boxes: Box[] = [normalizeBox(from[0], from[1], to[0], to[1])];
  if (annotation.kind === "arrow") {
    const [left, right] = arrowHead(from, to, w);
    appearance += `${nums(left[0], left[1])} m ${nums(to[0], to[1])} l ${nums(right[0], right[1])} l S\n`;
    boxes.push(normalizeBox(left[0], left[1], right[0], right[1]));
  }
  return {
    subtype: "Line",
    rect: padBox(unionBoxes(boxes), w + 1),
    appearance: style + appearance,
    extra: {
      L: [from[0], from[1], to[0], to[1]],
      LE: ["None", annotation.kind === "arrow" ? "OpenArrow" : "None"],
      BS: { W: w },
    },
  };
}

/** Text showing operators for pieces of a line, each in its font, from (x, baseline). */
function showParts(
  parts: FontPart[],
  names: Map<PDFFont, string>,
  x: number,
  baseline: number,
  size: number,
): string {
  let out = `1 0 0 1 ${nums(x, baseline)} Tm\n`;
  for (const part of parts) {
    if (!part.text) continue;
    const shaped = part.shaped ? shapeText(part.font, part.text, size) : null;
    const text = shaped
      ? shapedOperators(shaped)
      : `${part.font.encodeText(part.text).toString()} Tj`;
    const show = `/${names.get(part.font)} ${fmt(size)} Tf ${text}`;
    // Shaped letters are drawn in another order than they are read: the real text goes along.
    out += part.shaped
      ? `/Span <</ActualText ${PDFHexString.fromText(part.text).toString()}>> BDC ${show} EMC\n`
      : `${show}\n`;
    // The next piece starts where this one ends: Tj moves the text position.
  }
  return out;
}

function freeText(annotation: TextAnnotation, fonts: Array<PDFFont | null>): Built {
  const format = textFormat(annotation);
  const [r, g, b] = hexToRgb(annotation.color);
  const size = annotation.fontSize;
  const spacing = format.letterSpacing;
  const lines = textLines(annotation.text).map((line) => splitByFont(line, fonts));
  const widths = lines.map((parts) => partsWidth(parts, size, spacing));
  const width = Math.max(1, ...widths);
  const height = size * format.lineHeight * lines.length;
  const pad = format.background ? Math.max(2, size * 0.2) : 1;
  const rect: Box = [
    annotation.x - pad,
    annotation.y - height - pad,
    annotation.x + width + pad + 1,
    annotation.y + pad,
  ];

  // One resource name per font used.
  const names = new Map<PDFFont, string>();
  for (const parts of lines) {
    for (const part of parts) {
      if (!names.has(part.font)) names.set(part.font, `F${names.size + 1}`);
    }
  }
  if (names.size === 0) names.set(fonts[0]!, "F1");

  let appearance = "";
  if (format.background) {
    const [br, bg, bb] = hexToRgb(format.background);
    appearance += `${nums(br, bg, bb)} rg ${nums(rect[0], rect[1], rect[2] - rect[0], rect[3] - rect[1])} re f\n`;
  }
  appearance += `BT ${nums(r, g, b)} rg${spacing ? ` ${fmt(spacing)} Tc` : ""}\n`;
  const positions = lines.map((_, index) => ({
    x: annotation.x + alignOffset(format.align, width, widths[index]),
    baseline: lineBaseline(annotation.y, size, index, format.lineHeight),
  }));
  lines.forEach((parts, index) => {
    const { x, baseline } = positions[index];
    appearance += showParts(parts, names, x, baseline, size);
  });
  appearance += "ET\n";
  const decorations = lines.flatMap((_, index) =>
    decorationLines(format, positions[index].x, positions[index].baseline, widths[index], size),
  );
  if (decorations.length) {
    appearance += `${nums(r, g, b)} RG\n`;
    for (const [x1, x2, y, thickness] of decorations) {
      appearance += `${fmt(thickness)} w ${nums(x1, y)} m ${nums(x2, y)} l S\n`;
    }
  }
  const firstName = names.values().next().value ?? "F1";
  return {
    subtype: "FreeText",
    rect,
    appearance,
    resources: { Font: Object.fromEntries([...names].map(([font, name]) => [name, font.ref])) },
    extra: {
      Contents: PDFHexString.fromText(annotation.text),
      DA: PDFString.of(`/${firstName} ${fmt(size)} Tf ${nums(r, g, b)} rg`),
      Q: format.align === "center" ? 1 : format.align === "right" ? 2 : 0,
      BS: { W: 0 },
    },
  };
}

function note(annotation: NoteAnnotation): Built {
  const [r, g, b] = hexToRgb(annotation.color);
  const { x, y } = annotation;
  // The icon is drawn on a 20 × 20 grid measured from its top-left corner, like the app's icon.
  const p = (ix: number, iy: number) => nums(x + (ix * NOTE_SIZE) / 20, y - (iy * NOTE_SIZE) / 20);
  const appearance = [
    "1 j 1 J 0.24 0.27 0.33 RG 1 w",
    `${nums(r, g, b)} rg`,
    `${p(2.5, 1.5)} m ${p(13.5, 1.5)} l ${p(17.5, 5.5)} l ${p(17.5, 18.5)} l ${p(2.5, 18.5)} l h B`,
    `${nums(r + (1 - r) * 0.55, g + (1 - g) * 0.55, b + (1 - b) * 0.55)} rg`,
    `${p(13.5, 1.5)} m ${p(13.5, 5.5)} l ${p(17.5, 5.5)} l h B`,
    "1.2 w",
    ...[9, 12].map((iy) => `${p(5.5, iy)} m ${p(14.5, iy)} l S`),
    `${p(5.5, 15)} m ${p(11.5, 15)} l S`,
  ].join("\n");
  return {
    subtype: "Text",
    rect: [x, y - NOTE_SIZE, x + NOTE_SIZE, y],
    appearance: appearance + "\n",
    extra: {
      Contents: PDFHexString.fromText(annotation.text),
      Name: "Comment",
      Open: false,
    },
  };
}

function addAnnotation(doc: PDFDocument, page: PDFPage, id: string, color: string, built: Built) {
  const { context } = doc;
  const [x1, y1, x2, y2] = built.rect;
  const appearance = context.register(
    context.stream(built.appearance, {
      Type: "XObject",
      Subtype: "Form",
      BBox: [x1, y1, x2, y2],
      ...(built.resources ? { Resources: built.resources } : {}),
    }),
  );
  const dict = context.obj({
    Type: "Annot",
    Subtype: built.subtype,
    Rect: [x1, y1, x2, y2],
    C: hexToRgb(color),
    F: 4,
    P: page.ref,
    AP: { N: appearance },
    ...built.extra,
  });
  dict.set(PDFName.of("NM"), PDFString.of(id));
  dict.set(PDFName.of("T"), PDFHexString.fromText("PDF Studio"));
  dict.set(PDFName.of("M"), PDFString.fromDate(new Date()));
  page.node.addAnnot(context.register(dict));
}

/** Wrap the page's existing content in q/Q so drawing added after it starts from a clean state. */
export function isolateContent(doc: PDFDocument, page: PDFPage) {
  const start: PDFRef = doc.context.register(doc.context.stream("q\n"));
  const end: PDFRef = doc.context.register(doc.context.stream("\nQ\n"));
  page.node.wrapContentStreams(start, end);
}

/** The cover picture of a text edit embedded in the document, or null when it has none. */
async function embedCover(page: PDFPage, dataUrl: string | undefined) {
  if (!dataUrl?.startsWith("data:image/png;base64,")) return null;
  try {
    return await page.doc.embedPng(dataUrl);
  } catch {
    return null;
  }
}

export interface DrawPartsOptions {
  x: number;
  y: number;
  size: number;
  color: [number, number, number];
  opacity?: number;
  /** Turn, in degrees counter-clockwise, around (x, y). */
  angle?: number;
}

/**
 * Draw one line of text into the page, piece by piece in each piece's font (see
 * {@link splitByFont}), with Bangla shaped and carrying its real text.
 */
export function drawTextParts(page: PDFPage, parts: FontPart[], options: DrawPartsOptions) {
  const { x, y, size, color, opacity = 1, angle = 0 } = options;
  const radians = (angle * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const operators: PDFOperator[] = [pushGraphicsState()];
  if (opacity < 1) {
    const state = page.node.newExtGState(
      "GS",
      page.doc.context.obj({ Type: "ExtGState", ca: opacity, CA: opacity }),
    );
    operators.push(setGraphicsState(state));
  }
  operators.push(
    beginText(),
    setFillingRgbColor(...color),
    setTextMatrix(cos, sin, -sin, cos, x, y),
  );
  for (const part of parts) {
    if (!part.text) continue;
    const key = page.node.newFontDictionary(part.font.name, part.font.ref);
    operators.push(setFontAndSize(key, size));
    const shaped = part.shaped ? shapeText(part.font, part.text, size) : null;
    if (shaped) {
      operators.push(
        PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence, [
          PDFName.of("Span"),
          `<</ActualText ${PDFHexString.fromText(part.text).toString()}>>`,
        ]),
        ...shapedPageOperators(shaped),
        PDFOperator.of(PDFOperatorNames.EndMarkedContent),
      );
    } else {
      operators.push(showText(part.font.encodeText(part.text)));
    }
  }
  operators.push(endText(), popGraphicsState());
  page.pushOperators(...operators);
}

/** The operators of shapedOperators, for drawing on a page with pdf-lib. */
function shapedPageOperators(shaped: Shaped): PDFOperator[] {
  const raised = shaped.runs.some((run) => run.rise !== 0);
  const rise = (value: number) =>
    PDFOperator.of(PDFOperatorNames.SetTextRise, [PDFNumber.of(value)]);
  const operators = shaped.runs.flatMap((run) => [
    ...(raised ? [rise(run.rise)] : []),
    // A raw argument is written as it is: the array of shapes and moves.
    PDFOperator.of(PDFOperatorNames.ShowTextAdjusted, [`[${run.items}]`]),
  ]);
  return raised ? [...operators, rise(0)] : operators;
}

/** Hide the original text or picture with the page as it is behind it. */
async function drawCover(page: PDFPage, { box, background, image, parts }: PageCoverPart) {
  const [x1, y1, x2, y2] = box;
  const cover = await embedCover(page, image);
  page.pushOperators(PDFOperator.of(PDFOperatorNames.BeginMarkedContent, [PDFName.of(COVER_MARK)]));
  if (cover) {
    // The page behind the old text, drawn only where its letters stood.
    page.pushOperators(pushGraphicsState());
    if (parts?.length) {
      page.pushOperators(
        ...parts.map(([left, bottom, right, top]) =>
          rectangle(left, bottom, right - left, top - bottom),
        ),
        clip(),
        endPath(),
      );
    }
    page.drawImage(cover, { x: x1, y: y1, width: x2 - x1, height: y2 - y1 });
    page.pushOperators(popGraphicsState());
  } else {
    const [br, bg, bb] = hexToRgb(background);
    page.drawRectangle({ x: x1, y: y1, width: x2 - x1, height: y2 - y1, color: rgb(br, bg, bb) });
  }
  page.pushOperators(PDFOperator.of(PDFOperatorNames.EndMarkedContent));
}

/** Draw `name` upright in the annotation's box, from a drawing of the given size. */
function placed(annotation: ImageAnnotation | EquationAnnotation, width: number, height: number) {
  const [a, b, c, d, e, f] = uprightMatrix(annotation.box, annotation.turn);
  return concatTransformationMatrix(a / width, b / width, c / height, d / height, e, f);
}

async function drawPicture(
  page: PDFPage,
  annotation: ImageAnnotation,
  embedded: Map<string, PDFImage>,
) {
  let image = embedded.get(annotation.src);
  if (!image) {
    image = annotation.src.startsWith("data:image/png")
      ? await page.doc.embedPng(annotation.src)
      : await page.doc.embedJpg(annotation.src);
    embedded.set(annotation.src, image);
  }
  const name = page.node.newXObject("Image", image.ref);
  page.pushOperators(
    pushGraphicsState(),
    placed(annotation, 1, 1),
    drawObject(name),
    popGraphicsState(),
  );
}

/** Move a highlight, comment or the like of the PDF itself to a new box, or remove it. */
function moveNote(page: PDFPage, { id, from }: { id: string; from: Box }, to: Box | null) {
  const { context } = page.doc;
  const notes = page.node.Annots();
  const refOf = (index: number) => {
    const ref = notes!.get(index);
    return ref instanceof PDFRef ? ref : null;
  };
  const numberOf = (ref: PDFRef | null) =>
    ref && `${ref.objectNumber}R${ref.generationNumber || ""}`;
  const at = Array.from({ length: notes?.size() ?? 0 }).findIndex(
    (_, index) => numberOf(refOf(index)) === id,
  );
  if (!notes || at < 0) return;
  const ref = refOf(at)!;
  const note = context.lookup(ref, PDFDict);
  if (!to) {
    const popup = note.get(PDFName.of("Popup"));
    notes.remove(at);
    for (let index = notes.size() - 1; index >= 0; index -= 1) {
      if (popup && notes.get(index) === popup) notes.remove(index);
    }
    return;
  }
  const mapX = (x: number) => to[0] + ((x - from[0]) * (to[2] - to[0])) / (from[2] - from[0]);
  const mapY = (y: number) => to[1] + ((y - from[1]) * (to[3] - to[1])) / (from[3] - from[1]);
  // All of these are lists of points: x, y, x, y…
  const mapped = (list: PDFArray): PDFArray => {
    const next = context.obj([]);
    list.asArray().forEach((entry, index) => {
      const value = context.lookup(entry);
      if (value instanceof PDFArray) next.push(mapped(value));
      else if (value instanceof PDFNumber) {
        next.push(PDFNumber.of((index % 2 ? mapY : mapX)(value.asNumber())));
      } else next.push(entry);
    });
    return next;
  };
  for (const key of ["Rect", "QuadPoints", "InkList", "L", "Vertices", "CL"]) {
    const list = context.lookup(note.get(PDFName.of(key)));
    if (list instanceof PDFArray) note.set(PDFName.of(key), mapped(list));
  }
}

/** PDF path operators for the M, L, C and Z commands of a formula. */
export function pathOperators(path: string): string {
  const names: Record<string, string> = { M: "m", L: "l", C: "c", Z: "h" };
  return [...path.matchAll(/([MLCZ])([^MLCZ]*)/g)]
    .map(([, command, values]) => `${values.trim()} ${names[command]}`.trim())
    .join("\n");
}

function drawEquation(page: PDFPage, annotation: EquationAnnotation) {
  const name = page.node.newXObject(
    "Formula",
    page.doc.context.register(
      page.doc.context.flateStream(
        `${nums(...hexToRgb(annotation.color))} rg\n${pathOperators(annotation.path)}\nf\n`,
        {
          Type: "XObject",
          Subtype: "Form",
          BBox: [-1, -1, annotation.size[0] + 1, annotation.size[1] + 1],
        },
      ),
    ),
  );
  page.pushOperators(
    pushGraphicsState(),
    placed(annotation, ...annotation.size),
    drawObject(name),
    popGraphicsState(),
  );
}

async function drawTextEdit(page: PDFPage, annotation: TextEditAnnotation, fonts: FontCache) {
  const format = textFormat(annotation);
  // A passage has a line of text for each of its lines; other text is one line.
  const passage = annotation.lineGap
    ? annotation
    : { ...annotation, text: textLines(annotation.text).join(" ") };
  const text = editLines(passage).join(" ");
  const { tail } = annotation;
  if (!text && !tail) return;
  const original = annotation.originalText ?? passage.text;
  const originalLines = textLines(original);
  const textFonts = await fonts.forText(format, text + originalLines.join(" "));
  const [r, g, b] = hexToRgb(annotation.color);
  const size = annotation.fontSize;
  const spacing = format.letterSpacing;
  // The new text takes the same room as the PDF's own font did.
  const stretch = fitScale(
    annotation.fitWidth,
    Math.max(
      0,
      ...originalLines.map((line) => partsWidth(splitByFont(line, textFonts), size, spacing)),
    ),
  );
  const widthOf = (line: string) =>
    partsWidth(splitByFont(line, textFonts), size, spacing) * stretch;
  page.pushOperators(pushGraphicsState());
  if (spacing) page.pushOperators(setCharacterSpacing(spacing));
  if (stretch !== 1) {
    page.pushOperators(
      PDFOperator.of(PDFOperatorNames.SetTextHorizontalScaling, [
        PDFNumber.of(Math.round(stretch * 1000) / 10),
      ]),
    );
  }
  const drawn: Array<{ x: number; baseline: number; width: number }> = [];
  const drawPart = (part: ReturnType<typeof splitByFont>[number], x: number, baseline: number) => {
    if (part.shaped) {
      // Shaped letters are drawn in another order than they are read: the real text goes along.
      page.pushOperators(
        PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence, [
          PDFName.of("Span"),
          `<</ActualText ${PDFHexString.fromText(part.text).toString()}>>`,
        ]),
      );
    }
    const shaped = part.shaped ? shapeText(part.font, part.text, size) : null;
    if (shaped) {
      // Written with the font's own positions for marks (see shapedText.ts).
      const key = page.node.newFontDictionary(part.font.name, part.font.ref);
      page.pushOperators(
        beginText(),
        setFillingRgbColor(r, g, b),
        setFontAndSize(key, size),
        setTextMatrix(1, 0, 0, 1, x, baseline),
        ...shapedPageOperators(shaped),
        endText(),
      );
    } else {
      page.drawText(part.text, { x, y: baseline, size, font: part.font, color: rgb(r, g, b) });
    }
    if (part.shaped) page.pushOperators(PDFOperator.of(PDFOperatorNames.EndMarkedContent));
  };
  for (const { text: line, x: start, baseline, spread } of editLayout(passage, widthOf)) {
    // A filled line goes word by word, with more room at each space.
    const pieces = spread > 0 ? line.split(/(?<= )/) : [line];
    let x = start;
    for (const piece of pieces) {
      for (const part of splitByFont(piece, textFonts)) {
        if (!part.text) continue;
        drawPart(part, x, baseline);
        x += partsWidth([part], size, spacing) * stretch;
      }
      if (piece.endsWith(" ")) x += spread;
    }
    drawn.push({ x: start, baseline, width: x - start });
  }
  page.pushOperators(popGraphicsState());
  for (const line of drawn) {
    if (!line.width) continue;
    for (const [lx1, lx2, y, thickness] of decorationLines(
      format,
      line.x,
      line.baseline,
      line.width,
      annotation.fontSize,
    )) {
      page.drawLine({
        start: { x: lx1, y },
        end: { x: lx2, y },
        thickness,
        color: rgb(r, g, b),
      });
    }
  }
  if (tail) {
    // The rest of the line as it looked, after the new text.
    const picture = await embedCover(page, tail.src);
    const [line] = drawn;
    if (picture && line) {
      page.drawImage(picture, {
        x: line.x + line.width + (line.width ? tail.gap : 0),
        y: line.baseline - tail.below,
        width: tail.width,
        height: tail.below + tail.above,
      });
    }
  }
}

/**
 * Write annotations into the PDF. Highlights, shapes, ink, text boxes and notes become standard
 * PDF annotations (with appearances, so every viewer shows them and other editors can change
 * them). Text edits are drawn into the page content: the page as it is behind the
 * old text, and the new text on top. The old text is covered, not removed, so it can still be selected or extracted.
 */
export async function applyAnnotations(
  bytes: Uint8Array,
  annotations: Annotation[],
  /** Installed fonts used by text, from loadAnnotationFonts (main thread only). */
  fontFiles: FontFiles = {},
): Promise<Uint8Array> {
  if (annotations.length === 0) return bytes;
  const doc = await loadSource(bytes);
  const pages = doc.getPages();
  const fonts = new FontCache(doc, fontFiles);
  const pictures = new Map<string, PDFImage>();

  // What goes into the page itself, in layers: first every cover over old text, then pictures and
  // formulas, then the new text. So a cover never hides text that was moved to its place.
  const drawn = annotations.filter(
    (annotation) =>
      annotation.kind === "textEdit" ||
      annotation.kind === "image" ||
      annotation.kind === "equation",
  );
  for (const number of new Set(drawn.map((annotation) => annotation.page))) {
    const page = pages[number - 1];
    if (!page) continue;
    // The text read from a picture that moves or from words that are replaced goes with them.
    removeInvisibleText(
      page,
      drawn.flatMap((annotation) => {
        const cover = annotation.page === number && pageCover(annotation, true);
        return cover ? [cover.box] : [];
      }),
    );
    isolateContent(doc, page);
  }
  for (const annotation of drawn) {
    const page = pages[annotation.page - 1];
    const cover = page && pageCover(annotation, true);
    if (cover) await drawCover(page, cover);
  }
  for (const annotation of drawn) {
    const page = pages[annotation.page - 1];
    if (page && annotation.kind === "image" && annotation.note) {
      moveNote(page, annotation.note, annotation.src ? annotation.box : null);
    } else if (page && annotation.kind === "image" && annotation.src)
      await drawPicture(page, annotation, pictures);
    else if (page && annotation.kind === "equation") drawEquation(page, annotation);
  }

  for (const annotation of annotations) {
    const page = pages[annotation.page - 1];
    if (!page) {
      throw new RangeError(`Page ${annotation.page} does not exist in this PDF.`);
    }
    switch (annotation.kind) {
      case "highlight":
      case "underline":
      case "strikeout":
        if (annotation.rects.length) {
          addAnnotation(doc, page, annotation.id, annotation.color, markup(annotation));
        }
        break;
      case "ink":
        if (annotation.strokes.some((stroke) => stroke.length >= 2)) {
          addAnnotation(doc, page, annotation.id, annotation.color, ink(annotation));
        }
        break;
      case "rectangle":
      case "ellipse":
      case "line":
      case "arrow":
        addAnnotation(doc, page, annotation.id, annotation.color, shape(annotation));
        break;
      case "text":
        if (annotation.text.trim()) {
          const textFonts = await fonts.forText(textFormat(annotation), annotation.text);
          addAnnotation(
            doc,
            page,
            annotation.id,
            annotation.color,
            freeText(annotation, textFonts),
          );
        }
        break;
      case "note":
        addAnnotation(doc, page, annotation.id, annotation.color, note(annotation));
        break;
      case "textEdit":
        await drawTextEdit(page, annotation, fonts);
        break;
    }
  }

  doc.setProducer("PDF Studio");
  doc.setModificationDate(new Date());
  return doc.save();
}
