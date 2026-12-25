import { BENGALI, MATH_FAMILY, bengaliFamily, unicodeFamily } from "./scripts";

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
  /** Used for letters `fontFace` lacks: the closest full font to one taken from the PDF. */
  fallbackFace?: string | null;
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

/** What is drawn over a place on the page to hide something there. */
export interface PageCoverPart {
  box: Box;
  background: string;
  /** PNG data URL of the page without what is hidden; left out when it is one plain colour. */
  image?: string;
  /** Where `image` is drawn; left out: everywhere in the box. */
  parts?: Box[];
}

/** A picture placed on the page. Written into the page content when saved. */
export interface ImageAnnotation extends AnnotationBase {
  kind: "image";
  box: Box;
  /** PNG or JPEG data URL. Empty once a picture of the page itself was removed. */
  src: string;
  /**
   * For a picture or drawing that was on the page already: what hides it in its old place.
   * `saved` is the same for the saved page, when its highlights are drawn over that.
   */
  lifted?: PageCoverPart & { saved?: PageCoverPart };
  /**
   * It stands for a highlight, comment or the like that is in the PDF: its number there and its
   * old place. When saved, that one is moved or removed itself, and keeps all it holds.
   */
  note?: { id: string; from: Box };
  /** The item it stands on, which takes it along when it moves. */
  on?: string;
  /** The page's own rotation, so the picture stands upright on pages saved sideways. */
  turn?: number;
  /** For a picture that was on the page already: where it stood there. */
  from?: Box;
}

/** A formula, drawn as outlines so it looks the same everywhere. */
export interface EquationAnnotation extends AnnotationBase {
  kind: "equation";
  box: Box;
  /** The formula in LaTeX, to change it later. */
  tex: string;
  /** Absolute M, L, C and Z commands in a box of `size`, with y pointing up. */
  path: string;
  size: [width: number, height: number];
  turn?: number;
}

/**
 * Replacement text: a box in the page's own background colour covers the original text and
 * the new text is drawn on top in the original's font style, size and colour. This is written
 * into the page content when saved, not as a comment.
 */
export interface TextEditAnnotation extends AnnotationBase, TextFormatting {
  kind: "textEdit";
  /** Area of the original text, covered with `background`. It stays when the new text moves. */
  cover: Box;
  /** Width of the new text on the page, in points. */
  width?: number;
  x: number;
  baseline: number;
  fontSize: number;
  font: FontFamily;
  text: string;
  /**
   * A picture of the page in `cover` without the old letters, as a PNG data URL. Used instead of
   * a flat colour when anything else is there: a picture, table lines, another line of text.
   */
  coverImage?: string;
  /** Where the old letters stood: only there is `coverImage` drawn. Left out: everywhere. */
  coverParts?: Box[];
  /** The page's own colour behind the text. Another `background` is a fill the user chose. */
  pageColor?: string;
  /** What covers the old letters in the saved page, when its highlights are drawn over that. */
  savedCover?: { background: string; image?: string; parts?: Box[] };
  /** The old letters are part of a picture, so the picture would take them along. */
  inPicture?: boolean;
  /** The item it stands on, which takes it along when it moves. */
  on?: string;
  /** Width of the original text in points, and the original text, so new text can be fitted. */
  fitWidth?: number;
  originalText?: string;
  /**
   * Text of several lines, such as a passage, has a line in its text for each: this far apart from
   * baseline to baseline, in points. Left out: one line.
   */
  lineGap?: number;
  /** The first line starts this far right of `x`, in points, as a passage can start mid-line. */
  indent?: number;
  /** The lines after the first start this far right of `x`, in points, as in a hanging indent. */
  hang?: number;
  /**
   * A passage that flows: the text as typed, with a line break only where a paragraph ends. Its
   * lines, in `text`, are filled up to `wrap` points right of `x`.
   */
  flow?: string;
  wrap?: number;
  /** How the lines of a flowing passage stand between `x` and `x + wrap`. Left out: on the left. */
  flowAlign?: "center" | "right" | "justify";
  /** The first lines of later paragraphs start this far right of `x`. Left out: as `hang`. */
  paraIndent?: number;
  /** Room between paragraphs beyond `lineGap`, in points. */
  paraGap?: number;
  /** The last line goes on in the page below, so it is filled like the lines before it. */
  continues?: boolean;
  /** Where each line starts right of `x`, for a passage whose lines stand each in its own place. */
  starts?: number[];
  /**
   * The rest of the line after the new text, as a picture of the page's own letters, `gap` points
   * after the new text: it moves along when the new text is longer or shorter, and looks as it
   * did. `below` and `above` are how far it reaches from the baseline.
   */
  tail?: { text: string; src: string; gap: number; width: number; below: number; above: number };
}

export type Annotation =
  | MarkupAnnotation
  | InkAnnotation
  | ShapeAnnotation
  | TextAnnotation
  | NoteAnnotation
  | TextEditAnnotation
  | ImageAnnotation
  | EquationAnnotation;

/** Whether the user gave replaced text a fill, instead of leaving the page as it is behind it. */
const isFilled = ({ background, pageColor }: TextEditAnnotation) =>
  pageColor !== undefined && background !== undefined && background !== pageColor;

/** The picture that hides the old text on screen, or null when a plain colour does. */
export function coverPicture(
  annotation: TextEditAnnotation,
): { image: string; parts?: Box[] } | null {
  const { coverImage: image, coverParts: parts } = annotation;
  return image && !isFilled(annotation) ? { image, parts } : null;
}

/** What hides the old text in the saved page: a picture, or a plain colour. */
export function savedCover(annotation: TextEditAnnotation): {
  background: string;
  image?: string;
  parts?: Box[];
} {
  if (annotation.savedCover && !isFilled(annotation)) return annotation.savedCover;
  return { background: annotation.background ?? "#ffffff", ...coverPicture(annotation) };
}

/** What an item hides of the page as it was, on screen or in the saved page. */
export function pageCover(annotation: Annotation, saved = false): PageCoverPart | null {
  if (annotation.kind === "image") {
    if (saved && annotation.note) return null;
    return (saved && annotation.lifted?.saved) || (annotation.lifted ?? null);
  }
  if (annotation.kind !== "textEdit") return null;
  const background = annotation.background ?? "#ffffff";
  return {
    box: annotation.cover,
    ...(saved ? savedCover(annotation) : { background, ...coverPicture(annotation) }),
  };
}

/** Whether there is nothing left to see of an item but what hides the old place. */
export const isRemoved = (annotation: Annotation): boolean =>
  annotation.kind === "textEdit"
    ? !annotation.text.trim()
    : annotation.kind === "image" && !annotation.src;

/** An item taken off the page; null when nothing has to stay, not even a cover. */
export function removedItem(annotation: Annotation): Annotation | null {
  // The original text or picture does not come back.
  if (annotation.kind === "textEdit") return { ...annotation, text: "" };
  if (annotation.kind === "image" && annotation.lifted) return { ...annotation, src: "" };
  return null;
}

/** Changed items in their old places, new ones at the end, and `removed` taken off the page. */
export function withChanges(
  list: Annotation[],
  changed: readonly Annotation[],
  removed: Iterable<string> = [],
): Annotation[] {
  const next = new Map(list.map((item) => [item.id, item]));
  for (const item of changed) next.set(item.id, item);
  for (const id of removed) {
    const item = next.get(id);
    const left = item && removedItem(item);
    if (left) next.set(id, left);
    else next.delete(id);
  }
  return [...next.values()];
}

/** The chosen items and those that still stand on them. */
export function withCarried(list: readonly Annotation[], ids: Iterable<string>): Set<string> {
  const all = new Set(ids);
  const byId = new Map(list.map((item) => [item.id, item]));
  for (let size = -1; size !== all.size; ) {
    size = all.size;
    for (const item of list) {
      if (!("on" in item) || !item.on || !all.has(item.on) || isRemoved(item)) continue;
      const carrier = byId.get(item.on);
      if (!carrier) continue;
      const [x1, y1, x2, y2] = annotationBounds(item);
      const middle: Point = [(x1 + x2) / 2, (y1 + y2) / 2];
      if (insideBox(middle, annotationBounds(carrier), 0)) all.add(item.id);
    }
  }
  return all;
}

/** The formatting of added or replaced text, with defaults for missing fields. */
export function textFormat(annotation: TextAnnotation | TextEditAnnotation): TextFormat {
  return {
    font: annotation.font ?? "sans",
    fontFace: annotation.fontFace ?? null,
    fallbackFace: annotation.fallbackFace ?? null,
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
export function cssFontStack(
  format: Pick<TextFormat, "font"> & { fontFace?: string | null; fallbackFace?: string | null },
) {
  const standard = cssFontFamily(format.font).split(", ");
  const generic = standard.pop();
  const fallbacks = [bengaliFamily(format.font), unicodeFamily(format.font), MATH_FAMILY].map(
    (family) => `"${family}"`,
  );
  const faces = [format.fontFace, format.fallbackFace]
    .filter((face): face is string => Boolean(face))
    .map((face) => `"${face.replace(/["\\]/g, "")}"`);
  return [...faces, ...standard, ...fallbacks, generic].join(", ");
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

/** The lines of replaced text: one, unless it is a passage of several. */
export const editLines = (annotation: TextEditAnnotation): string[] =>
  annotation.lineGap ? textLines(annotation.text) : [annotation.text];

/**
 * Which lines of replaced text end a paragraph: in a flowing passage those after which its text
 * has a line break, and the last line unless it goes on in the page. Each line of other text.
 */
export function paragraphEnds(annotation: TextEditAnnotation): boolean[] {
  const lines = editLines(annotation);
  if (annotation.flow === undefined) return lines.map(() => true);
  const ends = lines.map(() => false);
  let line = 0;
  for (const paragraph of textLines(annotation.flow)) {
    if (line >= lines.length) break;
    let rest = paragraph;
    // Each paragraph takes one line or more; a line ends where the next one starts in the text.
    do {
      const text = lines[line];
      rest = rest.startsWith(text) ? rest.slice(text.length).replace(/^ /, "") : "";
      line += 1;
    } while (rest && line < lines.length);
    ends[line - 1] = true;
  }
  ends[lines.length - 1] = !annotation.continues;
  return ends;
}

/** Where each line of replaced text starts on the left, at its baseline. */
export function editLinePlaces(annotation: TextEditAnnotation): Point[] {
  const { x, starts, flow } = annotation;
  const ends = paragraphEnds(annotation);
  let baseline = annotation.baseline;
  return editLines(annotation).map((_, index) => {
    const opensParagraph = index > 0 && flow !== undefined && ends[index - 1];
    if (index > 0) {
      baseline -= (annotation.lineGap ?? 0) + (opensParagraph ? (annotation.paraGap ?? 0) : 0);
    }
    const offset = starts?.length
      ? starts[Math.min(index, starts.length - 1)]
      : index === 0
        ? (annotation.indent ?? 0)
        : opensParagraph
          ? (annotation.paraIndent ?? annotation.hang ?? 0)
          : (annotation.hang ?? 0);
    return [x + offset, baseline];
  });
}

/** Where line `index` of replaced text starts: its left end at its baseline. */
export function editLineStart(annotation: TextEditAnnotation, index: number): Point {
  return editLinePlaces(annotation)[index] ?? [annotation.x, annotation.baseline];
}

/** A line of replaced text in its place: `spread` is the room added at each space, in points. */
export interface PlacedLine {
  text: string;
  x: number;
  baseline: number;
  spread: number;
}

/**
 * The lines of replaced text in their places. `widthOf` gives how wide a line is drawn, in
 * points, so that lines of a flowing passage can be centred, put on the right or filled.
 */
export function editLayout(
  annotation: TextEditAnnotation,
  widthOf: (line: string) => number,
): PlacedLine[] {
  const places = editLinePlaces(annotation);
  const ends = paragraphEnds(annotation);
  const { wrap, flowAlign: align } = annotation;
  return editLines(annotation).map((text, index) => {
    const [start, baseline] = places[index];
    if (wrap === undefined || !align) return { text, x: start, baseline, spread: 0 };
    const width = widthOf(text);
    if (align === "center") {
      return { text, x: annotation.x + (wrap - width) / 2, baseline, spread: 0 };
    }
    if (align === "right") return { text, x: annotation.x + wrap - width, baseline, spread: 0 };
    const spaces = text.trimEnd().split(" ").length - 1;
    const room = annotation.x + wrap - start - width;
    const spread = !ends[index] && spaces > 0 && room > 0 ? room / spaces : 0;
    // A line with a long word after it is not pulled apart word by word.
    return {
      text,
      x: start,
      baseline,
      spread: spread <= annotation.fontSize * 3 ? spread : 0,
    };
  });
}

/** How far right of `x` line `index` of a flowing passage starts. */
function flowOffset(annotation: TextEditAnnotation, index: number, opensParagraph: boolean) {
  if (annotation.flowAlign === "center" || annotation.flowAlign === "right") return 0;
  if (index === 0) return annotation.indent ?? 0;
  return opensParagraph ? (annotation.paraIndent ?? annotation.hang ?? 0) : (annotation.hang ?? 0);
}

/**
 * The lines of a flowing passage with its text changed to `flow`: each paragraph filled up to
 * the passage's width, measured with `widthOf`. The lines before the change, and those after it
 * that start with the same text as before, stay as they were.
 */
export function reflowPassage(
  annotation: TextEditAnnotation,
  flow: string,
  widthOf: (line: string) => number,
): string[] {
  const wrap = annotation.wrap ?? Infinity;
  const before = annotation.flow ?? "";
  const oldLines = annotation.flow === undefined ? [] : editLines(annotation);
  const oldEnds = paragraphEnds(annotation);
  // Where each old line starts in the old text, and whether it opens a paragraph.
  const oldStarts: number[] = [];
  let at = 0;
  for (const [index, line] of oldLines.entries()) {
    oldStarts.push(at);
    at += line.length;
    if (before[at] === "\n" || (before[at] === " " && !oldEnds[index])) at += 1;
  }
  const consistent = at === before.length;
  let same = 0;
  while (same < flow.length && same < before.length && flow[same] === before[same]) same += 1;
  if (consistent && same === flow.length && same === before.length) return oldLines;

  // The old lines that end before the first change.
  const lines: string[] = [];
  let next = 0;
  let opens = true;
  if (consistent) {
    for (const [index, line] of oldLines.entries()) {
      const end = oldStarts[index] + line.length;
      if (end >= same) break;
      lines.push(line);
      next = oldStarts[index + 1] ?? before.length;
      opens = oldEnds[index];
    }
  }
  const shift = flow.length - before.length;
  while (next <= flow.length) {
    const index = lines.length;
    // From here on the text is as it was, and so are its lines.
    const old = consistent ? oldStarts.findIndex((start) => start === next - shift) : -1;
    if (
      old > 0 &&
      index > 0 &&
      next > same &&
      oldEnds[old - 1] === opens &&
      flow.slice(next) === before.slice(oldStarts[old])
    ) {
      return [...lines, ...oldLines.slice(old)];
    }
    const room = wrap - flowOffset(annotation, index, index > 0 && opens);
    const breakAt = flow.indexOf("\n", next);
    const stop = breakAt < 0 ? flow.length : breakAt;
    // Fill the line: it may end before a space, after a hyphen between letters, or where the
    // paragraph ends. A word too long for a line has one of its own.
    let end = -1;
    for (let place = next + 1; place <= stop; place += 1) {
      const breaks =
        place === stop ||
        (flow[place] === " " && flow[place - 1] !== " ") ||
        (flow[place - 1] === "-" &&
          /\p{L}/u.test(flow[place - 2] ?? "") &&
          /\p{L}/u.test(flow[place]));
      if (!breaks) continue;
      if (end >= 0 && widthOf(flow.slice(next, place)) > room + 0.01) break;
      end = place;
    }
    if (end < 0) end = stop;
    lines.push(flow.slice(next, end));
    if (end === stop) {
      if (stop === flow.length) break;
      next = stop + 1;
      opens = true;
    } else {
      next = flow[end] === " " ? end + 1 : end;
      opens = false;
    }
  }
  return lines;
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
      return textEditBounds(annotation);
    case "image":
    case "equation":
      return annotation.box;
  }
}

/** Where replaced text stands now; the place of the original when its text was deleted. */
function textEditBounds(annotation: TextEditAnnotation): Box {
  const { cover, text, x, baseline, fontSize, tail } = annotation;
  if (!text.trim() && !tail) return cover;
  const [below, above] = BENGALI.test(text) ? [0.35, 1.12] : [0.28, 0.95];
  const width = annotation.width ?? annotation.fitWidth ?? cover[2] - cover[0] - 2;
  const places = editLinePlaces(annotation);
  const last = places[places.length - 1][1];
  return [
    x - 1,
    last - Math.max(fontSize * below, tail?.below ?? 0),
    x + width + 1,
    baseline + Math.max(fontSize * above, tail?.above ?? 0),
  ];
}

const shiftBox = (box: Box, dx: number, dy: number): Box => [
  box[0] + dx,
  box[1] + dy,
  box[2] + dx,
  box[3] + dy,
];

/**
 * A picture made `factor` times as large around its middle, keeping its shape. It stays at least
 * a few points on its shorter side.
 */
export function scalePicture(picture: ImageAnnotation, factor: number): ImageAnnotation {
  const [x1, y1, x2, y2] = picture.box;
  const [width, height] = [x2 - x1, y2 - y1];
  const least = Math.min(1, MIN_SIDE / Math.max(0.1, Math.min(width, height)));
  const scale = Math.max(factor, least);
  const [cx, cy] = [(x1 + x2) / 2, (y1 + y2) / 2];
  const [half, high] = [(width * scale) / 2, (height * scale) / 2];
  return { ...picture, box: [cx - half, cy - high, cx + half, cy + high] };
}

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
      // The cover stays over the original text, which would show again otherwise.
      return { ...a, x: a.x + dx, baseline: a.baseline + dy } as T;
    case "image":
    case "equation":
      return { ...a, box: shiftBox(a.box, dx, dy) } as T;
  }
}

/**
 * A handle of a selected item: which edges it moves (-1 left or bottom, 1 right or top, 0 neither,
 * in PDF space), or one end of a line.
 */
export type ResizeHandle = { x: -1 | 0 | 1; y: -1 | 0 | 1 } | "from" | "to";

const CORNERS: ResizeHandle[] = [
  { x: -1, y: -1 },
  { x: 1, y: -1 },
  { x: -1, y: 1 },
  { x: 1, y: 1 },
];
const SIDES: ResizeHandle[] = [
  { x: -1, y: 0 },
  { x: 1, y: 0 },
  { x: 0, y: -1 },
  { x: 0, y: 1 },
];

/** The handles an item can be resized with. */
export function resizeHandles(annotation: Annotation): ResizeHandle[] {
  switch (annotation.kind) {
    case "note":
      return [];
    case "line":
    case "arrow":
      return ["from", "to"];
    case "textEdit":
      return annotation.text.trim() ? CORNERS : [];
    case "text":
    case "equation":
      return CORNERS;
    default:
      return [...CORNERS, ...SIDES];
  }
}

/** Smallest side of a resized item, in points. */
const MIN_SIDE = 4;

/** The annotation with one of its handles dragged to `point`. */
export function resizeAnnotation<T extends Annotation>(
  annotation: T,
  handle: ResizeHandle,
  point: Point,
): T {
  const a = annotation as Annotation;
  if (typeof handle === "string") {
    return (a.kind === "line" || a.kind === "arrow" ? { ...a, [handle]: point } : a) as T;
  }
  const from = annotationBounds(a);
  const size = [Math.max(from[2] - from[0], 0.1), Math.max(from[3] - from[1], 0.1)];
  // Scale along each axis, measured from the opposite edge.
  let sx = handle.x === 0 ? 1 : (handle.x > 0 ? point[0] - from[0] : from[2] - point[0]) / size[0];
  let sy = handle.y === 0 ? 1 : (handle.y > 0 ? point[1] - from[1] : from[3] - point[1]) / size[1];
  sx = Math.max(sx, Math.min(1, MIN_SIDE / size[0]));
  sy = Math.max(sy, Math.min(1, MIN_SIDE / size[1]));
  const isText = a.kind === "text" || a.kind === "textEdit";
  const corner = handle.x !== 0 && handle.y !== 0;
  if (isText || a.kind === "equation" || (a.kind === "image" && corner)) {
    let scale = Math.max(sx, sy);
    if (isText) scale = Math.max(4, Math.min(400, a.fontSize * scale)) / a.fontSize;
    sx = scale;
    sy = scale;
  }
  const mapX = (x: number) =>
    handle.x < 0 ? from[2] - (from[2] - x) * sx : from[0] + (x - from[0]) * sx;
  const mapY = (y: number) =>
    handle.y < 0 ? from[3] - (from[3] - y) * sy : from[1] + (y - from[1]) * sy;
  const mapBox = (box: Box): Box => [mapX(box[0]), mapY(box[1]), mapX(box[2]), mapY(box[3])];
  switch (a.kind) {
    case "highlight":
    case "underline":
    case "strikeout":
      return { ...a, rects: a.rects.map(mapBox) } as T;
    case "ink":
      return {
        ...a,
        strokes: a.strokes.map((stroke) =>
          stroke.map((value, index) => (index % 2 === 0 ? mapX(value) : mapY(value))),
        ),
      } as T;
    case "rectangle":
    case "ellipse":
      return {
        ...a,
        from: [mapX(a.from[0]), mapY(a.from[1])],
        to: [mapX(a.to[0]), mapY(a.to[1])],
      } as T;
    case "image":
    case "equation":
      return { ...a, box: mapBox(a.box) } as T;
    case "text":
      return {
        ...a,
        x: mapX(a.x),
        y: mapY(a.y),
        width: a.width * sx,
        fontSize: a.fontSize * sx,
        letterSpacing: (a.letterSpacing ?? 0) * sx,
      } as T;
    case "textEdit":
      return {
        ...a,
        x: mapX(a.x),
        baseline: mapY(a.baseline),
        fontSize: a.fontSize * sx,
        letterSpacing: (a.letterSpacing ?? 0) * sx,
        fitWidth: a.fitWidth && a.fitWidth * sx,
        width: a.width && a.width * sx,
        ...(a.lineGap && { lineGap: a.lineGap * sx }),
        ...(a.indent && { indent: a.indent * sx }),
        ...(a.hang && { hang: a.hang * sx }),
        ...(a.wrap !== undefined && { wrap: a.wrap * sx }),
        ...(a.paraIndent !== undefined && { paraIndent: a.paraIndent * sx }),
        ...(a.paraGap && { paraGap: a.paraGap * sx }),
        ...(a.starts && { starts: a.starts.map((start) => start * sx) }),
        ...(a.tail && {
          tail: {
            ...a.tail,
            gap: a.tail.gap * sx,
            width: a.tail.width * sx,
            below: a.tail.below * sx,
            above: a.tail.above * sx,
          },
        }),
      } as T;
    default:
      return annotation;
  }
}

/**
 * The matrix that draws a unit square upright in `box` on a page shown turned by `turn` degrees
 * clockwise, as [a, b, c, d, e, f].
 */
export function uprightMatrix(
  [x1, y1, x2, y2]: Box,
  turn = 0,
): [number, number, number, number, number, number] {
  const width = x2 - x1;
  const height = y2 - y1;
  switch (((turn % 360) + 360) % 360) {
    case 90:
      return [0, height, -width, 0, x2, y1];
    case 180:
      return [-width, 0, 0, -height, x2, y2];
    case 270:
      return [0, -height, width, 0, x1, y2];
    default:
      return [width, 0, 0, height, x1, y1];
  }
}

/** A box of the given upright size around `center`, on a page turned by `turn` degrees. */
export function boxAround(center: Point, width: number, height: number, turn = 0): Box {
  const [w, h] = turn % 180 === 0 ? [width, height] : [height, width];
  return [center[0] - w / 2, center[1] - h / 2, center[0] + w / 2, center[1] + h / 2];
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
    // What was deleted from the page leaves nothing to take hold of.
    if (isRemoved(annotation)) continue;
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
    case "textEdit":
    case "image":
    case "equation":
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

const MONO_NAME =
  /courier|mono|nimbus ?mon|consol|menlo|inconsolata|lucida ?console|andale|cousine/i;
const SERIF_NAME =
  /times|nimbus ?rom|georgia|garamond|cambria|palatino|book ?antiqua|minion|baskerville|caslon|didot|bodoni|merriweather|playfair|lora|crimson|charter|century ?schoolbook|constantia|perpetua|rockwell|lucida ?bright|caladea|tinos|gelasio|cormorant|libre ?baskerville|serif/i;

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
    bold:
      Boolean(flags.bold || flags.black) ||
      /bold|black|heavy|semibold|demi|-medi(ital)?$/i.test(clean),
    italic: Boolean(flags.italic) || /italic|oblique|-(regu|medi)ital$/i.test(clean),
  };
}
