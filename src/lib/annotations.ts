import { bengaliFamily, unicodeFamily } from "./scripts";

/**
 * Annotations drawn in Edit mode. Coordinates are in PDF user space of the unrotated page
 * (points, origin at the bottom left), so they stay put when the view is zoomed or rotated
 * and can be written into the PDF unchanged.
 */

/** A rectangle as [left, bottom, right, top]. */
export type Box = [number, number, number, number];
export type Point = [number, number];

export type FontFamily = "sans" | "serif" | "mono";
export type TextAlign = "left" | "center" | "right";

/**
 * Character and paragraph formatting of added or replaced text. Every field is optional on the
 * annotations so documents edited with older versions keep working; `textFormat` fills defaults.
 */
export interface TextFormatting {
  /** Standard font family; also the fallback when `fontFace` is not installed. */
  font?: FontFamily;
  /** An installed font family (such as "Georgia"), embedded into the PDF when saved. */
  fontFace?: string | null;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  /** Alignment of the lines of an added text box. */
  align?: TextAlign;
  /** Fill behind the text as #rrggbb; null or missing for none (added text) or white (edits). */
  background?: string | null;
  /** Distance between lines of an added text box, as a multiple of the font size. */
  lineHeight?: number;
  /** Extra space after each character, in points (negative is tighter). */
  letterSpacing?: number;
}

export type TextFormat = Required<TextFormatting>;

interface AnnotationBase {
  id: string;
  /** One-based page number. */
  page: number;
  /** Colour as #rrggbb. */
  color: string;
}

export interface MarkupAnnotation extends AnnotationBase {
  kind: "highlight" | "underline" | "strikeout";
  /** One box per line of marked text. */
  rects: Box[];
}

export interface InkAnnotation extends AnnotationBase {
  kind: "ink";
  /** Each stroke is a flat list x0, y0, x1, y1… */
  strokes: number[][];
  width: number;
}

export interface ShapeAnnotation extends AnnotationBase {
  kind: "rectangle" | "ellipse" | "line" | "arrow";
  from: Point;
  to: Point;
  width: number;
}

export interface TextAnnotation extends AnnotationBase, TextFormatting {
  kind: "text";
  /** Left edge. */
  x: number;
  /** Top edge. */
  y: number;
  fontSize: number;
  text: string;
  /** Width of the longest line, in points. */
  width: number;
}

export interface NoteAnnotation extends AnnotationBase {
  kind: "note";
  /** Top-left corner of the note icon. */
  x: number;
  y: number;
  text: string;
}

/**
 * Replacement text: a box in the page's own background colour covers the original text and
 * the new text is drawn on top in the original's font style, size and colour. This is written
 * into the page content when saved, not as a comment.
 */
export interface TextEditAnnotation extends AnnotationBase, TextFormatting {
  kind: "textEdit";
  /** Area covered with `background` (white when missing). */
  cover: Box;
  x: number;
  baseline: number;
  fontSize: number;
  font: FontFamily;
  text: string;
  /**
   * A picture of the page behind the old text with the letters painted out, as a PNG data URL.
   * Used instead of a flat colour when the text sits on a gradient or picture (slides).
   */
  coverImage?: string;
  /** Width of the original text in points, and the original text, so new text can be fitted. */
  fitWidth?: number;
  originalText?: string;
}

export type Annotation =
  | MarkupAnnotation
  | InkAnnotation
  | ShapeAnnotation
  | TextAnnotation
  | NoteAnnotation
  | TextEditAnnotation;

export type AnnotationKind = Annotation["kind"];

/** The formatting of added or replaced text, with defaults for missing fields. */
export function textFormat(annotation: TextAnnotation | TextEditAnnotation): TextFormat {
  return {
    font: annotation.font ?? "sans",
    fontFace: annotation.fontFace ?? null,
    bold: annotation.bold ?? false,
    italic: annotation.italic ?? false,
    underline: annotation.underline ?? false,
    strike: annotation.strike ?? false,
    align: annotation.kind === "text" ? (annotation.align ?? "left") : "left",
    lineHeight: annotation.kind === "text" ? (annotation.lineHeight ?? LINE_HEIGHT) : LINE_HEIGHT,
    letterSpacing: annotation.letterSpacing ?? 0,
    background:
      annotation.kind === "textEdit"
        ? (annotation.background ?? "#ffffff")
        : (annotation.background ?? null),
  };
}

/**
 * CSS font list for a format: the installed font first, then the standard one, then the Bangla
 * and Unicode fonts that come with the app (the ones saving uses for letters the others lack).
 */
export function cssFontStack(format: Pick<TextFormat, "font"> & { fontFace?: string | null }) {
  const standard = cssFontFamily(format.font).split(", ");
  const generic = standard.pop();
  const fallbacks = [bengaliFamily(format.font), unicodeFamily(format.font)].map(
    (family) => `"${family}"`,
  );
  const face = format.fontFace ? [`"${format.fontFace.replace(/["\\]/g, "")}"`] : [];
  return [...face, ...standard, ...fallbacks, generic].join(", ");
}

/** Key of an installed font file for a family and style (see FontFiles). */
export function fontFileKey(face: string, bold: boolean, italic: boolean): string {
  return `${face}|${bold ? 1 : 0}|${italic ? 1 : 0}`;
}

/** Installed font files to embed when saving, by fontFileKey. */
export type FontFiles = Record<string, { bytes: Uint8Array; subset: boolean }>;

/** CSS font-weight / font-style / text-decoration for a format. */
export function cssTextStyle(format: TextFormat) {
  const decorations = [format.underline && "underline", format.strike && "line-through"];
  return {
    fontFamily: cssFontStack(format),
    fontWeight: format.bold ? 700 : 400,
    fontStyle: format.italic ? "italic" : "normal",
    textDecoration: decorations.filter(Boolean).join(" ") || "none",
  } as const;
}

/** Size of a sticky-note icon, in points. */
export const NOTE_SIZE = 20;
/** Line height of added text, as a multiple of the font size. */
export const LINE_HEIGHT = 1.2;
/** Distance from the top of a text line to its baseline, as a multiple of the font size. */
export const ASCENT = 0.9;

let counter = 0;
export function createAnnotationId(): string {
  counter += 1;
  return `ann-${Date.now().toString(36)}-${counter}`;
}

export function normalizeBox(x1: number, y1: number, x2: number, y2: number): Box {
  return [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
}

export function unionBoxes(boxes: Box[]): Box {
  return boxes.reduce<Box>(
    (all, box) => [
      Math.min(all[0], box[0]),
      Math.min(all[1], box[1]),
      Math.max(all[2], box[2]),
      Math.max(all[3], box[3]),
    ],
    [Infinity, Infinity, -Infinity, -Infinity],
  );
}

export function padBox(box: Box, amount: number): Box {
  return [box[0] - amount, box[1] - amount, box[2] + amount, box[3] + amount];
}

export function textLines(text: string): string[] {
  return text.replace(/\r\n?/g, "\n").split("\n");
}

/** Baseline of line `index` of added text whose top edge is `top`. */
export function lineBaseline(
  top: number,
  fontSize: number,
  index: number,
  lineHeight = LINE_HEIGHT,
): number {
  return top - fontSize * (ASCENT + lineHeight * index);
}

/**
 * Horizontal scale that makes replaced text as wide as the original was, so a standard font
 * standing in for the PDF's own font takes the same room. `naturalWidth` is the original text's
 * width in the replacement font. Kept between 0.7 and 1.3 so letters never look distorted.
 */
export function fitScale(fitWidth: number | undefined, naturalWidth: number): number {
  if (!fitWidth || !(naturalWidth > 0)) return 1;
  return Math.max(0.7, Math.min(1.3, fitWidth / naturalWidth));
}

/** Length of the arrow head for a line of the given width. */
export function arrowHeadLength(width: number): number {
  return Math.max(8, width * 4);
}

/** The two outer points of an open arrow head at `to`. */
export function arrowHead(from: Point, to: Point, width: number): [Point, Point] {
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const length = arrowHeadLength(width);
  const spread = Math.PI / 7;
  return [
    [to[0] - length * Math.cos(angle - spread), to[1] - length * Math.sin(angle - spread)],
    [to[0] - length * Math.cos(angle + spread), to[1] - length * Math.sin(angle + spread)],
  ];
}

/** The area an annotation occupies on the page. */
export function annotationBounds(annotation: Annotation): Box {
  switch (annotation.kind) {
    case "highlight":
    case "underline":
    case "strikeout":
      return unionBoxes(annotation.rects);
    case "ink": {
      const points: Box[] = [];
      for (const stroke of annotation.strokes) {
        for (let index = 0; index + 1 < stroke.length; index += 2) {
          points.push([stroke[index], stroke[index + 1], stroke[index], stroke[index + 1]]);
        }
      }
      return padBox(unionBoxes(points), annotation.width / 2);
    }
    case "rectangle":
    case "ellipse":
      return padBox(
        normalizeBox(annotation.from[0], annotation.from[1], annotation.to[0], annotation.to[1]),
        annotation.width / 2,
      );
    case "line":
    case "arrow": {
      const box = normalizeBox(
        annotation.from[0],
        annotation.from[1],
        annotation.to[0],
        annotation.to[1],
      );
      const pad =
        annotation.kind === "arrow" ? arrowHeadLength(annotation.width) : annotation.width;
      return padBox(box, pad / 2 + 1);
    }
    case "text": {
      const lines = textLines(annotation.text).length;
      const height = annotation.fontSize * (annotation.lineHeight ?? LINE_HEIGHT) * lines;
      return [annotation.x, annotation.y - height, annotation.x + annotation.width, annotation.y];
    }
    case "note":
      return [annotation.x, annotation.y - NOTE_SIZE, annotation.x + NOTE_SIZE, annotation.y];
    case "textEdit":
      return annotation.cover;
  }
}

const shiftBox = (box: Box, dx: number, dy: number): Box => [
  box[0] + dx,
  box[1] + dy,
  box[2] + dx,
  box[3] + dy,
];

/** A copy of the annotation moved by (dx, dy) points. */
export function translateAnnotation<T extends Annotation>(
  annotation: T,
  dx: number,
  dy: number,
): T {
  const a = annotation as Annotation;
  switch (a.kind) {
    case "highlight":
    case "underline":
    case "strikeout":
      return { ...a, rects: a.rects.map((box) => shiftBox(box, dx, dy)) } as T;
    case "ink":
      return {
        ...a,
        strokes: a.strokes.map((stroke) =>
          stroke.map((value, index) => value + (index % 2 === 0 ? dx : dy)),
        ),
      } as T;
    case "rectangle":
    case "ellipse":
    case "line":
    case "arrow":
      return {
        ...a,
        from: [a.from[0] + dx, a.from[1] + dy],
        to: [a.to[0] + dx, a.to[1] + dy],
      } as T;
    case "text":
    case "note":
      return { ...a, x: a.x + dx, y: a.y + dy } as T;
    case "textEdit":
      return {
        ...a,
        cover: shiftBox(a.cover, dx, dy),
        x: a.x + dx,
        baseline: a.baseline + dy,
      } as T;
  }
}

function distanceToSegment(point: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / lengthSquared));
  return Math.hypot(point[0] - (a[0] + t * dx), point[1] - (a[1] + t * dy));
}

const insideBox = (point: Point, box: Box, slack: number) =>
  point[0] >= box[0] - slack &&
  point[0] <= box[2] + slack &&
  point[1] >= box[1] - slack &&
  point[1] <= box[3] + slack;

/** Whether `point` touches the annotation, within `tolerance` points. */
export function hitsAnnotation(annotation: Annotation, point: Point, tolerance: number): boolean {
  switch (annotation.kind) {
    case "line":
    case "arrow":
      return (
        distanceToSegment(point, annotation.from, annotation.to) <= annotation.width / 2 + tolerance
      );
    case "ink":
      return annotation.strokes.some((stroke) => {
        if (stroke.length === 2) {
          return Math.hypot(point[0] - stroke[0], point[1] - stroke[1]) <= annotation.width;
        }
        for (let index = 0; index + 3 < stroke.length; index += 2) {
          const a: Point = [stroke[index], stroke[index + 1]];
          const b: Point = [stroke[index + 2], stroke[index + 3]];
          if (distanceToSegment(point, a, b) <= annotation.width / 2 + tolerance) return true;
        }
        return false;
      });
    case "highlight":
    case "underline":
    case "strikeout":
      return annotation.rects.some((box) => insideBox(point, box, tolerance));
    default:
      return insideBox(point, annotationBounds(annotation), tolerance);
  }
}

/** The topmost annotation on `page` under `point`, if any. */
export function hitTest(
  annotations: Annotation[],
  page: number,
  point: Point,
  tolerance: number,
): Annotation | undefined {
  for (let index = annotations.length - 1; index >= 0; index -= 1) {
    const annotation = annotations[index];
    if (annotation.page === page && hitsAnnotation(annotation, point, tolerance)) {
      return annotation;
    }
  }
  return undefined;
}

/**
 * Join the boxes of selected text into one box per line: boxes that overlap vertically by
 * at least half their height and touch (or nearly touch) horizontally are merged.
 */
export function mergeLineBoxes(boxes: Box[]): Box[] {
  const sorted = boxes
    .filter((box) => box[2] - box[0] > 0.1 && box[3] - box[1] > 0.1)
    .sort((a, b) => b[3] + b[1] - (a[3] + a[1]) || a[0] - b[0]);
  const lines: Box[] = [];
  for (const box of sorted) {
    const height = box[3] - box[1];
    const line = lines.find((candidate) => {
      const overlap = Math.min(candidate[3], box[3]) - Math.max(candidate[1], box[1]);
      const minHeight = Math.min(height, candidate[3] - candidate[1]);
      const gap = Math.max(box[0] - candidate[2], candidate[0] - box[2]);
      return overlap >= minHeight * 0.5 && gap <= Math.max(height, minHeight) * 0.75;
    });
    if (line) {
      line[0] = Math.min(line[0], box[0]);
      line[1] = Math.min(line[1], box[1]);
      line[2] = Math.max(line[2], box[2]);
      line[3] = Math.max(line[3], box[3]);
    } else {
      lines.push([...box]);
    }
  }
  return lines;
}

/** Drop points closer than `minDistance` to the previous kept point (keeps the last one). */
export function simplifyStroke(stroke: number[], minDistance = 0.75): number[] {
  if (stroke.length <= 4) return stroke.slice();
  const result = [stroke[0], stroke[1]];
  for (let index = 2; index + 1 < stroke.length; index += 2) {
    const isLast = index + 2 >= stroke.length;
    const dx = stroke[index] - result[result.length - 2];
    const dy = stroke[index + 1] - result[result.length - 1];
    if (isLast || Math.hypot(dx, dy) >= minDistance) result.push(stroke[index], stroke[index + 1]);
  }
  return result;
}

/** False for annotations too small or empty to keep (a click without a drag, blank text). */
export function isMeaningful(annotation: Annotation): boolean {
  switch (annotation.kind) {
    case "highlight":
    case "underline":
    case "strikeout":
      return annotation.rects.length > 0;
    case "ink":
      return annotation.strokes.some((stroke) => stroke.length >= 2);
    case "rectangle":
    case "ellipse":
      return (
        Math.abs(annotation.to[0] - annotation.from[0]) >= 2 &&
        Math.abs(annotation.to[1] - annotation.from[1]) >= 2
      );
    case "line":
    case "arrow":
      return (
        Math.hypot(annotation.to[0] - annotation.from[0], annotation.to[1] - annotation.from[1]) >=
        3
      );
    case "text":
      return annotation.text.trim().length > 0;
    case "note":
      return true;
    case "textEdit":
      return true;
  }
}

export function hexToRgb(hex: string): [number, number, number] {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return [0, 0, 0];
  const value = Number.parseInt(match[1], 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

/** CSS font stack that matches the PDF standard font used when saving. */
export function cssFontFamily(font: FontFamily): string {
  if (font === "serif") return '"Times New Roman", Times, serif';
  if (font === "mono") return '"Courier New", Courier, monospace';
  return "Helvetica, Arial, sans-serif";
}

/** Map a pdf.js font family ("serif", "sans-serif", "monospace") to ours. */
export function fontFamilyFromCss(family: string | undefined): FontFamily {
  if (!family) return "sans";
  if (/mono/i.test(family)) return "mono";
  if (/sans/i.test(family)) return "sans";
  if (/serif/i.test(family)) return "serif";
  return "sans";
}

export interface DetectedFont {
  family: FontFamily;
  bold: boolean;
  italic: boolean;
}

const MONO_NAME = /courier|mono|consol|menlo|inconsolata|lucida ?console|andale|cousine/i;
const SERIF_NAME =
  /times|georgia|garamond|cambria|palatino|book ?antiqua|minion|baskerville|caslon|didot|bodoni|merriweather|playfair|lora|crimson|charter|century ?schoolbook|constantia|perpetua|rockwell|lucida ?bright|caladea|tinos|gelasio|cormorant|libre ?baskerville|serif/i;

/** Common sans-serif fonts, including the open fonts LibreOffice uses in place of Office ones. */
const SANS_NAME =
  /arial|helvetica|calibri|carlito|aptos|verdana|tahoma|segoe|roboto|inter|lato|montserrat|arimo|liberation ?sans|dejavu ?sans|noto ?sans|open ?sans|source ?sans|poppins|nunito|raleway|ubuntu|futura|avenir|gill ?sans|century ?gothic|trebuchet|candara|corbel|franklin|myriad|frutiger|univers|sf ?pro|san ?francisco|lucida ?grande|lucida ?sans/i;

/**
 * Font family and style of PDF text, from the embedded font's name (such as
 * "ABCDEF+Georgia-BoldItalic") and the generic family pdf.js reports. Text replaced in Edit mode
 * is drawn with the closest standard font in the same style.
 */
export function detectFont(
  name: string | undefined,
  cssFamily: string | undefined,
  flags: { bold?: boolean; black?: boolean; italic?: boolean } = {},
): DetectedFont {
  const clean = (name ?? "").replace(/^[A-Z]{6}\+/, "");
  let family: FontFamily;
  if (!clean) family = fontFamilyFromCss(cssFamily);
  else if (MONO_NAME.test(clean)) family = "mono";
  else if (/sans/i.test(clean)) family = "sans";
  else if (SERIF_NAME.test(clean)) family = "serif";
  else if (SANS_NAME.test(clean)) family = "sans";
  else family = fontFamilyFromCss(cssFamily);
  return {
    family,
    bold: Boolean(flags.bold || flags.black) || /bold|black|heavy|semibold|demi/i.test(clean),
    italic: Boolean(flags.italic) || /italic|oblique/i.test(clean),
  };
}
