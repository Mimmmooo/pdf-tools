import { padBox, unionBoxes } from "./annotations";
import type { Box, PageCoverPart, Point } from "./annotations";
import { IDENTITY, imageBoxes } from "./convert/pageShapes";
import { logError } from "./log";
import {
  inkReach,
  isPlainBackground,
  mainColor,
  paintOutText,
  sampleTextColors,
} from "./pageColors";
import type { Pixels } from "./pageColors";
import { isLetterOf, paintingOps } from "./pageObjects";
import type { PageObject } from "./pageObjects";
import { pdfjsLib } from "./pdfjs";
import type { PDFPageProxy } from "./pdfjs";
import { BENGALI } from "./scripts";

/**
 * What the page looks like behind a line of its text. The page is drawn once more without the
 * letters of that line, so whatever is behind them (a picture, table lines, another line close
 * by) comes out as it really is. Letters that are only part of a picture are painted out instead.
 */

/** A line of text on the page, as "Edit text" knows it. */
export interface PageLine {
  text: string;
  box: Box;
  x: number;
  width: number;
  baseline: number;
  fontSize: number;
  /** The pieces the line came in, when there are several. */
  pieces?: PageLine[];
}

/** How to hide letters: a picture of the page without them, shown only where they stood. */
export interface Backdrop {
  /** The colour around the text (#rrggbb); all there is to draw when there is no picture. */
  background: string;
  /** PNG data URL of the whole cover; left out when it is one plain colour. */
  image?: string;
  /** The parts of the cover where the old letters stood. The rest of the page stays untouched. */
  parts?: Box[];
}

export interface PageCover extends Backdrop {
  cover: Box;
  /** The colour of the old letters (#rrggbb). */
  text: string;
  /** The letters are part of a picture, so what the PDF says about their colour is not it. */
  painted: boolean;
  /** The old letters as they look on the page, when they are part of a picture. */
  letters?: ImageData;
  /** Nothing can be seen of the line, such as old text under an edit that was saved. */
  hidden: boolean;
  /** Some of the line's pieces can be seen and others not: they are lines of their own. */
  partlyHidden: boolean;
  /** The same without the PDF's own highlights and comments, which are drawn over saved pages. */
  saved?: Backdrop;
  /** The letters of `HideRequest.lift` on their own, as a PNG data URL, and where they stand. */
  lifted?: { src: string; box: Box } | null;
}

/** The parts of a pdf.js glyph used here. */
export interface PageGlyph {
  width: number;
  isSpace?: boolean;
  /** What the glyph reads as. */
  unicode?: string;
}

/** The parts of pdf.js's drawing state that place letters. */
export interface TextState {
  fontSize: number;
  fontMatrix: number[];
  charSpacing: number;
  wordSpacing: number;
  fontDirection: number;
  textHScale: number;
}

/**
 * The glyphs of one drawing step without those that `erased` picks by how far along the line
 * they start. Each is replaced by a move of the same length, so the others stay in place.
 */
export function withoutGlyphs<G extends PageGlyph>(
  glyphs: ReadonlyArray<G | number>,
  state: TextState,
  erased: (along: number, glyph: G, advance: number) => boolean,
): Array<G | number> {
  const { fontSize, fontMatrix, charSpacing, wordSpacing, fontDirection } = state;
  const scale = state.textHScale * fontDirection;
  let x = 0;
  return glyphs.map((glyph) => {
    if (typeof glyph === "number") {
      x -= (glyph * fontSize) / 1000;
      return glyph;
    }
    const start = x;
    const advance =
      glyph.width * fontSize * fontMatrix[0] +
      ((glyph.isSpace ? wordSpacing : 0) + charSpacing) * fontDirection;
    x += advance;
    return erased(start * scale, glyph, advance * scale) ? (-advance * 1000) / fontSize : glyph;
  });
}

/**
 * The line a letter that starts at `point` belongs to: the nearest start before it. Of lines that
 * start in the same place it is the last one drawn, as edits are written over the old text.
 */
export function lineOfLetter<L extends PageLine>(
  [x, y]: readonly [number, number],
  lines: readonly L[],
): L | undefined {
  let owner: L | undefined;
  for (const line of lines) {
    const bangla = BENGALI.test(line.text);
    const along = line.fontSize * 0.02;
    if (Math.abs(y - line.baseline) > line.fontSize * (bangla ? 0.4 : 0.2)) continue;
    if (x < line.x - along || x > line.x + line.width + (bangla ? along : 0)) continue;
    if (!owner || line.x > owner.x - along) owner = line;
  }
  return owner;
}

/** The line and its copies drawn almost on top of it, which some PDFs use for bold or shadows. */
export function withCopies<L extends PageLine>(line: L, lines: readonly L[]): L[] {
  const near = line.fontSize * 0.2;
  const copies = lines.filter(
    (other) =>
      other !== line &&
      other.text.trim() === line.text.trim() &&
      Math.abs(other.x - line.x) < near &&
      Math.abs(other.baseline - line.baseline) < near,
  );
  return [line, ...copies];
}

/** Whether a line that was drawn later stands in the place of this one. */
export function hasLineOver<L extends PageLine>(line: L, lines: readonly L[]): boolean {
  const near = line.fontSize * 0.2;
  return lines
    .slice(lines.indexOf(line) + 1)
    .some(
      (other) =>
        Math.abs(other.baseline - line.baseline) < near &&
        Math.min(other.x + other.width, line.x + line.width) - Math.max(other.x, line.x) > near,
    );
}

/**
 * Whether a piece of a line cannot be seen, such as one under an earlier edit. `seen` are the
 * places where letters go when the whole line is left out.
 */
export function hasUnseenPiece<L extends PageLine>(
  line: L,
  lines: readonly L[],
  seen: readonly Box[],
): boolean {
  const order = lines.indexOf(line);
  return (line.pieces ?? []).some(({ x, width, baseline }) => {
    // Letters reach a little over their neighbours, so only the middle of a piece counts.
    if (seen.some((part) => part[0] < x + width * 0.75 && part[2] > x + width * 0.25)) return false;
    // Letters that count as those of older text below stay in the picture: they are not covered.
    const owner = lineOfLetter([x, baseline], lines);
    return !owner || lines.indexOf(owner) >= order;
  });
}

const differs = (one: Pixels, other: Pixels, index: number, limit: number) =>
  Math.abs(one.data[index] - other.data[index]) > limit ||
  Math.abs(one.data[index + 1] - other.data[index + 1]) > limit ||
  Math.abs(one.data[index + 2] - other.data[index + 2]) > limit;

/**
 * Where two pictures of the same size differ, as boxes [left, top, right, bottom] in pixels: one
 * for every letter or group of touching letters, with `margin` pixels around it.
 */
export function changedParts(before: Pixels, after: Pixels, margin: number): Box[] {
  const { width, height } = before;
  const parts: Box[] = [];
  let open: Box | null = null;
  for (let x = 0; x < width; x += 1) {
    let top = -1;
    let bottom = -1;
    for (let y = 0; y < height; y += 1) {
      if (!differs(before, after, (y * width + x) * 4, 2)) continue;
      if (top < 0) top = y;
      bottom = y;
    }
    if (top < 0) continue;
    const column: Box = [
      Math.max(0, x - margin),
      Math.max(0, top - margin),
      Math.min(width, x + 1 + margin),
      Math.min(height, bottom + 1 + margin),
    ];
    if (open && column[0] <= open[2]) {
      open[1] = Math.min(open[1], column[1]);
      open[2] = column[2];
      open[3] = Math.max(open[3], column[3]);
    } else {
      open = column;
      parts.push(open);
    }
  }
  return parts;
}

/**
 * The picture with its letters painted out and everything else as it was: pixels that stand out
 * from their surroundings take the colours of the nearest pixels that do not.
 */
export function paintOutLetters(pixels: Pixels): Uint8ClampedArray<ArrayBuffer> {
  const { data, width, height } = pixels;
  const { background } = sampleTextColors(pixels);
  const around = isPlainBackground(pixels, background)
    ? [1, 3, 5].map((start) => parseInt(background.slice(start, start + 2), 16))
    : null;
  const guess = around ? null : paintOutText(pixels);
  const reach = Math.max(1, Math.round(height / 30));
  const ink = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      const distance = Math.hypot(
        ...[0, 1, 2].map((c) => data[index + c] - (around ? around[c] : guess![index + c])),
      );
      if (distance <= 36) continue;
      // The soft edges of letters go with them.
      for (let v = Math.max(0, y - reach); v <= Math.min(height - 1, y + reach); v += 1) {
        ink.fill(1, v * width + Math.max(0, x - reach), v * width + Math.min(width, x + reach + 1));
      }
    }
  }
  const out = new Uint8ClampedArray(width * height * 4);
  out.set(data as ArrayLike<number>);
  const steps = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const place = y * width + x;
      if (!ink[place]) continue;
      const sum = [0, 0, 0];
      let total = 0;
      for (const [dx, dy] of steps) {
        let u = x + dx;
        let v = y + dy;
        while (u >= 0 && v >= 0 && u < width && v < height && ink[v * width + u]) {
          u += dx;
          v += dy;
        }
        if (u < 0 || v < 0 || u >= width || v >= height) continue;
        const weight = 1 / (Math.abs(u - x) + Math.abs(v - y));
        for (let c = 0; c < 3; c += 1) sum[c] += data[(v * width + u) * 4 + c] * weight;
        total += weight;
      }
      for (let c = 0; c < 3; c += 1) {
        out[place * 4 + c] = total ? sum[c] / total : around ? around[c] : guess![place * 4 + c];
      }
    }
  }
  return out;
}

/** Part of a picture. */
function cropped({ data, width }: Pixels, [left, top, right, bottom]: Box): ImageData {
  const out = new ImageData(right - left, bottom - top);
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const from = (y * width + x) * 4;
      const to = ((y - top) * out.width + x - left) * 4;
      for (let c = 0; c < 4; c += 1) out.data[to + c] = data[from + c];
    }
  }
  return out;
}

const isOneColour = (pixels: Pixels) => {
  for (let index = 4; index < pixels.data.length; index += 4) {
    for (let c = 0; c < 3; c += 1) {
      if (Math.abs(pixels.data[index + c] - pixels.data[c]) > 2) return false;
    }
  }
  return true;
};

/** The parts of pdf.js's drawing object used to leave things out; not part of its public API. */
interface Drawing {
  ctx: CanvasRenderingContext2D;
  current: TextState & {
    x: number;
    y: number;
    textRise: number;
    textMatrix: number[];
    font: { vertical?: boolean; isInvalidPDFjsFont?: boolean };
  };
  showText: (glyphs: Array<PageGlyph | number>) => void;
  beginGroup: (group: { matrix?: number[]; smask?: unknown }) => void;
  endGroup: (group: { smask?: unknown }) => void;
  endPath: () => void;
}

/** A letter of the page: where it ends along its line, and what it reads. */
interface LetterInfo {
  end: Point;
  text: string;
  space: boolean;
}

/** What to leave out of a drawing of the page. */
interface Filter {
  /** Letters that start at this point of the page. */
  letter: (point: Point, letter?: LetterInfo) => boolean;
  /** The picture drawn in this box of the page. */
  picture: (box: Box) => boolean;
  /** One of the page's painting steps, counted from 0. */
  paint: (index: number) => boolean;
  /** A whole highlight, comment or the like. */
  note: (id: string) => boolean;
}

type Step = (this: Drawing, ...args: unknown[]) => void;

/** Make a drawing leave out what `skip` picks. `toPage` turns pixels into places on the page. */
function leaveOut(drawing: Drawing, skip: Filter, toPage: (x: number, y: number) => Point) {
  const { showText, beginGroup, endGroup } = drawing;
  const steps = drawing as unknown as Record<number, Step>;
  const { OPS } = pdfjsLib;
  /** Inside the drawing of a mask, which is not on the page itself and stays whole. */
  let mask = 0;
  // Comments are drawn after the page, each between two steps of its own.
  let inNote: "kept" | "skipped" | null = null;
  const [beginNote, endNote] = [steps[OPS.beginAnnotation], steps[OPS.endAnnotation]];
  steps[OPS.beginAnnotation] = function (...args) {
    inNote = skip.note(args[0] as string) ? "skipped" : "kept";
    beginNote.apply(this, args);
  };
  steps[OPS.endAnnotation] = function (...args) {
    inNote = null;
    endNote.apply(this, args);
  };
  /** Whether to leave out a step that `skip` is asked about only on the page itself. */
  const leaves = (ask: () => boolean) => !mask && (inNote ? inNote === "skipped" : ask());
  // Transparency groups are drawn on a canvas of their own that starts at another corner.
  const corners: Point[] = [[0, 0]];
  const startGroup: Drawing["beginGroup"] = function (this: Drawing, group) {
    if (mask || group.smask) mask += 1;
    const outer = this.ctx.getTransform();
    if (group.matrix) outer.multiplySelf(new DOMMatrix(group.matrix));
    const canvas = this.ctx;
    beginGroup.call(this, group);
    if (this.ctx === canvas) return;
    const inner = this.ctx.getTransform();
    if (group.matrix) inner.multiplySelf(new DOMMatrix(group.matrix));
    const [x, y] = corners[corners.length - 1];
    corners.push([x + outer.e - inner.e, y + outer.f - inner.f]);
  };
  const finishGroup: Drawing["endGroup"] = function (this: Drawing, group) {
    if (mask) mask -= 1;
    const canvas = this.ctx;
    endGroup.call(this, group);
    if (this.ctx !== canvas) corners.pop();
  };
  const pageBox = (context: CanvasRenderingContext2D, matrix?: number[]): Box => {
    const { a, b, c, d, e, f } = matrix
      ? context.getTransform().multiplySelf(new DOMMatrix(matrix))
      : context.getTransform();
    const [left, top] = corners[corners.length - 1];
    return unionBoxes(
      [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ].map(([x, y]): Box => {
        const point = toPage(a * x + c * y + e + left, b * x + d * y + f + top);
        return [...point, ...point];
      }),
    );
  };
  const show: Drawing["showText"] = function (this: Drawing, glyphs) {
    const { current } = this;
    if (!current.fontSize || current.font.vertical || current.font.isInvalidPDFjsFont) {
      showText.call(this, glyphs);
      return;
    }
    const matrix = this.ctx.getTransform().multiplySelf(new DOMMatrix(current.textMatrix));
    const [left, top] = corners[corners.length - 1];
    const y = current.y + current.textRise;
    const at = (x: number) =>
      toPage(
        matrix.a * x + matrix.c * y + matrix.e + left,
        matrix.b * x + matrix.d * y + matrix.f + top,
      );
    const kept = withoutGlyphs(glyphs, current, (along, glyph, advance) => {
      const x = current.x + along;
      return leaves(() =>
        skip.letter(at(x), {
          end: at(x + advance),
          text: glyph.unicode ?? "",
          // pdf.js calls every letter drawn with the code of a space a space, even one that reads
          // as a letter, as joined Bangla letters can: those are letters.
          space: Boolean(glyph.isSpace) && !(glyph.unicode ?? "").trim(),
        }),
      );
    });
    showText.call(this, kept);
  };
  // pdf.js runs its steps by number, and some steps call others by name.
  Object.assign(drawing, {
    showText: show,
    [OPS.showText]: show,
    beginGroup: startGroup,
    [OPS.beginGroup]: startGroup,
    endGroup: finishGroup,
    [OPS.endGroup]: finishGroup,
  });
  let painted = -1;
  for (const step of paintingOps()) {
    const paint = steps[step];
    steps[step] = function (...args) {
      painted += 1;
      if (!leaves(() => skip.paint(painted))) paint.apply(this, args);
      // The path may also cut off what comes after it.
      else if (step !== OPS.shadingFill) this.endPath();
    };
  }
  for (const step of [
    OPS.paintImageXObject,
    OPS.paintInlineImageXObject,
    OPS.paintImageMaskXObject,
  ]) {
    const paint = steps[step];
    steps[step] = function (...args) {
      if (!leaves(() => skip.picture(pageBox(this.ctx)))) paint.apply(this, args);
    };
  }
  // pdf.js draws many small pictures of the same kind in one step.
  const kept = <T>(context: CanvasRenderingContext2D, items: T[], matrix: (item: T) => number[]) =>
    items.filter((item) => !leaves(() => skip.picture(pageBox(context, matrix(item)))));
  const positions = (
    context: CanvasRenderingContext2D,
    list: ArrayLike<number>,
    [a, b, c, d]: number[],
  ) => {
    const pairs = Array.from({ length: list.length / 2 }, (_, at) => [
      list[at * 2],
      list[at * 2 + 1],
    ]);
    return new Float32Array(kept(context, pairs, ([x, y]) => [a, b, c, d, x, y]).flat());
  };
  const repeat = steps[OPS.paintImageXObjectRepeat];
  steps[OPS.paintImageXObjectRepeat] = function (id, scaleX, scaleY, list) {
    const matrix = [scaleX as number, 0, 0, scaleY as number];
    const left = positions(this.ctx, list as Float32Array, matrix);
    if (left.length) repeat.call(this, id, scaleX, scaleY, left);
  };
  const repeatMask = steps[OPS.paintImageMaskXObjectRepeat];
  steps[OPS.paintImageMaskXObjectRepeat] = function (image, scaleX, skewX, skewY, scaleY, list) {
    const matrix = [scaleX, skewX ?? 0, skewY ?? 0, scaleY] as number[];
    const left = positions(this.ctx, list as Float32Array, matrix);
    if (left.length) repeatMask.call(this, image, scaleX, skewX, skewY, scaleY, left);
  };
  type Placed = { transform: number[] };
  const masks = steps[OPS.paintImageMaskXObjectGroup];
  steps[OPS.paintImageMaskXObjectGroup] = function (images) {
    masks.call(
      this,
      kept(this.ctx, images as Placed[], (item) => item.transform),
    );
  };
  const inline = steps[OPS.paintInlineImageXObjectGroup];
  steps[OPS.paintInlineImageXObjectGroup] = function (image, map) {
    inline.call(
      this,
      image,
      kept(this.ctx, map as Placed[], (item) => item.transform),
    );
  };
}

/** pdf.js's drawing object of a running task; undefined when a version keeps it elsewhere. */
function drawingOf(page: PDFPageProxy, task: object): Drawing | undefined {
  const { _intentStates: states } = page as unknown as {
    _intentStates?: Map<string, { renderTasks?: Set<{ task?: object; gfx?: Drawing }> }>;
  };
  for (const { renderTasks } of states?.values() ?? []) {
    for (const running of renderTasks ?? []) {
      if (running.task === task && running.gfx?.showText) return running.gfx;
    }
  }
  return undefined;
}

interface Area {
  /** The area in PDF space. */
  box: Box;
  scale: number;
  width: number;
  height: number;
}

/** Draw an area of the upright page, without what `skip` picks. */
async function drawArea(
  page: PDFPageProxy,
  area: Area,
  withNotes: boolean,
  skip?: Filter,
  clear = false,
): Promise<ImageData> {
  const canvas = document.createElement("canvas");
  canvas.width = area.width;
  canvas.height = area.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("No canvas to draw the page on.");
  const whole = page.getViewport({ scale: area.scale, rotation: 0 });
  const [left, top] = whole.convertToViewportPoint(area.box[0], area.box[3]);
  const viewport = page.getViewport({
    scale: area.scale,
    rotation: 0,
    offsetX: -left,
    offsetY: -top,
  });
  const { ENABLE, DISABLE } = pdfjsLib.AnnotationMode;
  const task = page.render({
    canvasContext: context,
    viewport,
    annotationMode: withNotes ? ENABLE : DISABLE,
    ...(clear && { background: "rgba(0, 0, 0, 0)" }),
  });
  if (skip) {
    let ready = false;
    task.onContinue = (next: () => void) => {
      // Called before the first step is drawn, and again between later ones.
      const drawing = ready ? undefined : drawingOf(page, task);
      if (drawing) {
        ready = true;
        leaveOut(drawing, skip, (x, y) => viewport.convertToPdfPoint(x, y) as Point);
      }
      next();
    };
  }
  await task.promise;
  const pixels = context.getImageData(0, 0, area.width, area.height);
  canvas.width = 0;
  return pixels;
}

function canvasOf(pixels: ImageData): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = pixels.width;
  canvas.height = pixels.height;
  canvas.getContext("2d")!.putImageData(pixels, 0, 0);
  return canvas;
}

const pictureOf = (pixels: ImageData) => canvasOf(pixels).toDataURL("image/png");

/** Whether the PDF itself has a highlight, comment or the like over a box. */
async function hasNotesOver(page: PDFPageProxy, box: Box): Promise<boolean> {
  const notes = (await page.getAnnotations()) as Array<{ subtype?: string; rect?: number[] }>;
  return notes.some(
    ({ subtype, rect }) =>
      subtype !== "Link" &&
      subtype !== "Popup" &&
      rect &&
      rect[0] < box[2] &&
      rect[2] > box[0] &&
      rect[1] < box[3] &&
      rect[3] > box[1],
  );
}

const sameBox = (a: Box, b: Box) => a.every((value, index) => Math.abs(value - b[index]) < 0.6);

/** Picks lines of text, pictures and drawings. `lines` are all lines of the page. */
function filterOf<L extends PageLine>(
  chosen: ReadonlySet<L>,
  lines: readonly L[],
  objects: readonly PageObject[],
): Filter {
  const pictures = objects.flatMap((object) => object.pictures);
  const paints = new Set(objects.flatMap((object) => object.paints));
  const slanted = objects.flatMap((object) => object.letters ?? []);
  return {
    letter: (point) => {
      const owner = lineOfLetter(point, lines);
      if (owner !== undefined && chosen.has(owner)) return true;
      return slanted.some((text) => isLetterOf(text, point));
    },
    picture: (box) => pictures.some((other) => sameBox(box, other)),
    paint: (index) => paints.has(index),
    note: (id) => objects.some((object) => object.note === id),
  };
}

/** The most pixels of an area that is drawn at once. */
const MOST_PIXELS = 12e6;

/** What to hide, and what the page has. */
export interface HideRequest<L extends PageLine> {
  hide: { lines: readonly L[]; objects: readonly PageObject[] };
  /** All lines of the page. */
  lines: readonly L[];
  /** What other edits have hidden already. */
  hidden: { lines: readonly L[]; objects: readonly PageObject[] };
  /** Pixels per point on screen. */
  zoom: number;
  /** The lines are hidden as one text, such as a passage: one cover for all of them. */
  together?: boolean;
  /** One of the lines to hide whose letters are wanted on their own, to be put elsewhere. */
  lift?: L;
}

const hexRgb = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) || 0);

/**
 * The letters that differ between two drawings of the same area, on their own: each pixel as
 * opaque as the letters were there over what is behind them. Gives the area they take, in pixels.
 */
export function lettersApart(
  before: Pixels,
  after: Pixels,
  colour: string,
): { pixels: ImageData; box: Box } | null {
  const { width, height } = before;
  const out = new ImageData(width, height);
  const text = hexRgb(colour);
  let [left, top, right, bottom] = [width, height, 0, 0];
  for (let index = 0; index < width * height * 4; index += 4) {
    let differs = 0;
    let contrast = 0;
    for (let c = 0; c < 3; c += 1) {
      differs = Math.max(differs, Math.abs(before.data[index + c] - after.data[index + c]));
      contrast = Math.max(contrast, Math.abs(text[c] - after.data[index + c]));
    }
    let alpha = contrast < 24 ? (differs > 24 ? 1 : 0) : Math.min(1, differs / contrast);
    if (alpha < 0.04) alpha = 0;
    if (!alpha) continue;
    for (let c = 0; c < 3; c += 1) {
      const value = (before.data[index + c] - (1 - alpha) * after.data[index + c]) / alpha;
      out.data[index + c] = Math.max(0, Math.min(255, Math.round(value)));
    }
    out.data[index + 3] = Math.round(alpha * 255);
    const x = (index / 4) % width;
    const y = Math.floor(index / 4 / width);
    [left, top] = [Math.min(left, x), Math.min(top, y)];
    [right, bottom] = [Math.max(right, x + 1), Math.max(bottom, y + 1)];
  }
  if (right <= left || bottom <= top) return null;
  const box: Box = [left, top, right, bottom];
  return { pixels: cropped(out, box), box };
}

/** What hides a picture or drawing of the page. */
export type ObjectCover = PageCoverPart & { saved?: PageCoverPart };

/**
 * How to hide lines of text, pictures and drawings of the page, all at once, so that only they go.
 * Gives null for a thing that cannot be seen on the page.
 */
export async function coversFor<L extends PageLine>(
  page: PDFPageProxy,
  { hide, lines, hidden, zoom, together = false, lift }: HideRequest<L>,
): Promise<{ lines: PageCover[]; objects: Array<ObjectCover | null> }> {
  // Room for letters that reach out of the line, such as long swashes and Bangla vowel signs.
  const roomy = (line: L): Box => {
    const [x1, y1, x2, y2] = line.box;
    const room = line.fontSize * 0.4;
    const ahead = BENGALI.test(line.text) ? line.fontSize * 1.5 : room;
    return [x1 - room, y1 - room, x2 + ahead, y2 + room];
  };
  const places = [...hide.lines.map(roomy), ...hide.objects.map(({ box }) => padBox(box, 2))];
  const [x1, y1, x2, y2] = unionBoxes(places);
  const wanted = hide.objects.length > 0 ? Math.max(4, Math.min(6, zoom)) : Math.max(6, zoom);
  const scale = Math.min(
    wanted,
    8000 / Math.max(x2 - x1, y2 - y1),
    Math.sqrt(MOST_PIXELS / ((x2 - x1) * (y2 - y1))),
  );
  const width = Math.ceil((x2 - x1) * scale);
  const height = Math.ceil((y2 - y1) * scale);
  const [left, top] = [x1, y2];
  const area: Area = {
    box: [left, top - height / scale, left + width / scale, top],
    scale,
    width,
    height,
  };
  const toPixels = (box: Box): Box => [
    Math.max(0, Math.floor((box[0] - left) * scale)),
    Math.max(0, Math.floor((top - box[3]) * scale)),
    Math.min(width, Math.ceil((box[2] - left) * scale)),
    Math.min(height, Math.ceil((top - box[1]) * scale)),
  ];
  const toPage = (box: Box): Box => [
    left + box[0] / scale,
    top - box[3] / scale,
    left + box[2] / scale,
    top - box[1] / scale,
  ];
  const shifted = (box: Box, x: number, y: number): Box => [
    box[0] + x,
    box[1] + y,
    box[2] + x,
    box[3] + y,
  ];

  const copies = (items: readonly L[]) => new Set(items.flatMap((item) => withCopies(item, lines)));
  const own = copies(hide.lines);
  const gone = copies([...hide.lines, ...hidden.lines]);
  const others = new Set([...gone].filter((item) => !own.has(item)));

  const backdrop = (after: ImageData, box: Box, parts: Box[]): Backdrop => {
    const clean = cropped(after, box);
    const background = mainColor(clean);
    if (isOneColour(clean)) return { background };
    return { background, image: pictureOf(clean), parts: parts.map(toPage) };
  };
  const around = (parts: Box[], box: Box) => unionBoxes([box, ...parts]);
  // On a small page view soft edges reach a whole screen pixel further than in this drawing.
  const soft = Math.ceil(scale * 1.25);
  const softened = ([x1, y1, x2, y2]: Box, inside: Box): Box => [
    Math.max(inside[0], x1 - soft),
    Math.max(inside[1], y1 - soft),
    Math.min(inside[2], x2 + soft),
    Math.min(inside[3], y2 + soft),
  ];

  const draw = async (withNotes: boolean) => {
    const before = await drawArea(page, area, withNotes, filterOf(others, lines, hidden.objects));
    const after = await drawArea(
      page,
      area,
      withNotes,
      filterOf(gone, lines, [...hidden.objects, ...hide.objects]),
    );
    // Whether letters are part of a picture is told from the page as it was: not from letters
    // painted out beside them a moment ago.
    const unpainted =
      hide.lines.length > 1
        ? new ImageData(new Uint8ClampedArray(after.data), after.width, after.height)
        : after;
    const ofLines = hide.lines.map((line) => {
      const place = toPixels(roomy(line));
      const was = cropped(before, place);
      const is = cropped(unpainted, place);
      const lineBox = shifted(toPixels(line.box), -place[0], -place[1]);
      let parts = changedParts(was, is, 2);
      const painted = parts.length === 0;
      if (painted) {
        // The letters are part of a picture, or drawn as shapes: paint them out.
        const { background } = sampleTextColors(cropped(was, lineBox));
        const beside: Box = [lineBox[2], lineBox[1], was.width, lineBox[3]];
        const reach =
          BENGALI.test(line.text) && beside[2] > beside[0]
            ? inkReach(cropped(was, beside), background, Math.ceil(line.fontSize * 0.15 * scale))
            : 0;
        const box: Box = [lineBox[0], lineBox[1], lineBox[2] + reach, lineBox[3]];
        const letters = cropped(was, box);
        const clean = new ImageData(paintOutLetters(letters), letters.width, letters.height);
        // Into the whole drawing, where lines beside it see it too.
        const [atX, atY] = [box[0] + place[0], box[1] + place[1]];
        for (let y = 0; y < clean.height; y += 1) {
          const from = y * clean.width * 4;
          after.data.set(
            clean.data.subarray(from, from + clean.width * 4),
            ((y + atY) * width + atX) * 4,
          );
        }
        parts = changedParts(was, cropped(after, place), 0);
      }
      return {
        line,
        painted,
        letters: cropped(was, lineBox),
        lineBox: shifted(lineBox, place[0], place[1]),
        seen: parts.map((part) => shifted(part, place[0], place[1])),
        parts: parts.map((part) => {
          const there = shifted(part, place[0], place[1]);
          return painted ? there : softened(there, place);
        }),
      };
    });
    const ofObjects = hide.objects.map((object) => {
      const place = toPixels(padBox(object.box, 2));
      const parts = changedParts(cropped(before, place), cropped(after, place), soft);
      const found = parts.map((part) => shifted(part, place[0], place[1]));
      // Also the parts of a picture that look like the paper, so none of it can be picked again.
      return found.length > 0 && object.pictures.length > 0
        ? [unionBoxes([toPixels(object.box), ...found])]
        : found;
    });
    let lifted: PageCover["lifted"];
    const lifting = lift && ofLines.find((item) => item.line === lift);
    if (lifting) {
      // Only what lies right of where the line starts: not the letters before it.
      const room = toPixels(roomy(lifting.line));
      const area: Box = [toPixels(lifting.line.box)[0], room[1], room[2], room[3]];
      const apart = lettersApart(
        cropped(before, area),
        cropped(after, area),
        sampleTextColors(lifting.letters).text,
      );
      lifted = apart && {
        src: pictureOf(apart.pixels),
        box: toPage(shifted(apart.box, area[0], area[1])),
      };
    }
    return { after, ofLines, ofObjects, lifted };
  };

  const shown = await draw(true);
  const saved = (await hasNotesOver(page, area.box)) ? await draw(false) : null;
  if (together && shown.ofLines.length > 0) {
    // One cover over all the lines, drawn only where their letters stood.
    const all = shown.ofLines;
    const parts = all.flatMap((line) => line.parts);
    const whole = unionBoxes(all.map((line) => around(line.parts, line.lineBox)));
    const first = all.find((line) => line.painted) ?? all[0];
    const cover: PageCover = {
      ...backdrop(shown.after, whole, parts),
      ...(lift && { lifted: shown.lifted ?? null }),
      cover: toPage(whole),
      text: sampleTextColors(all[0].letters).text,
      painted: all.some((line) => line.painted),
      ...(first.painted && { letters: first.letters }),
      hidden: all.some(
        ({ line, painted, parts: own }) =>
          painted && (own.length === 0 || hasLineOver(line, lines)),
      ),
      partlyHidden: all.some(
        ({ line, painted, seen }) => !painted && hasUnseenPiece(line, lines, seen.map(toPage)),
      ),
      ...(saved && {
        saved: backdrop(
          saved.after,
          whole,
          saved.ofLines.flatMap((line) => line.parts),
        ),
      }),
    };
    return { lines: [cover], objects: [] };
  }
  return {
    lines: shown.ofLines.map(({ line, painted, letters, lineBox, seen, parts }, index) => {
      // The whole line and every letter of it, also those that reach out of its box.
      const whole = around(parts, lineBox);
      return {
        ...backdrop(shown.after, whole, parts),
        cover: toPage(whole),
        text: sampleTextColors(letters).text,
        painted,
        ...(painted && { letters }),
        hidden: painted && (parts.length === 0 || hasLineOver(line, lines)),
        partlyHidden: !painted && hasUnseenPiece(line, lines, seen.map(toPage)),
        ...(saved && { saved: backdrop(saved.after, whole, saved.ofLines[index].parts) }),
      };
    }),
    objects: shown.ofObjects.map((parts, index) => {
      if (parts.length === 0) return null;
      const whole = unionBoxes(parts);
      const result: ObjectCover = { box: toPage(whole), ...backdrop(shown.after, whole, parts) };
      if (saved) {
        const other = saved.ofObjects[index];
        result.saved = {
          box: result.box,
          ...backdrop(saved.after, whole, other.length ? other : parts),
        };
      }
      return result;
    }),
  };
}

/**
 * The letters the page draws for each of `lines`, along them, in points: told apart from each
 * other the same way as when a line is hidden (see `lineOfLetter`).
 */
export async function lettersOfLines<L extends PageLine>(
  page: PDFPageProxy,
  lines: readonly L[],
): Promise<Map<L, Array<{ x: number; end: number; text: string; space: boolean }>>> {
  const found = new Map<L, Array<{ x: number; end: number; text: string; space: boolean }>>();
  if (lines.length === 0) return found;
  const box = page.view as Box;
  // Where the letters are does not depend on how sharp the drawing is.
  const scale = Math.min(0.5, 1000 / Math.max(box[2] - box[0], box[3] - box[1]));
  const area: Area = {
    box,
    scale,
    width: Math.max(1, Math.ceil((box[2] - box[0]) * scale)),
    height: Math.max(1, Math.ceil((box[3] - box[1]) * scale)),
  };
  await drawArea(page, area, false, {
    letter: (point, letter) => {
      const owner = letter && lineOfLetter(point, lines);
      if (owner) {
        let list = found.get(owner);
        if (!list) found.set(owner, (list = []));
        list.push({ x: point[0], end: letter.end[0], text: letter.text, space: letter.space });
      }
      return false;
    },
    picture: () => false,
    paint: () => false,
    note: () => false,
  });
  return found;
}

/**
 * How to hide a line of the page's text so that only its letters go. `lines` are all lines of the
 * page, and `hidden` what other edits have hidden already. `zoom` is the number of pixels per
 * point on screen.
 */
export async function coverForLine<L extends PageLine>(
  page: PDFPageProxy,
  line: L,
  lines: readonly L[],
  hidden: HideRequest<L>["hidden"],
  zoom: number,
): Promise<PageCover | null> {
  try {
    const hide = { lines: [line], objects: [] };
    return (await coversFor(page, { hide, lines, hidden, zoom })).lines[0];
  } catch (error) {
    logError("The page behind a line of text could not be drawn:", error);
    return null;
  }
}

/**
 * How to hide several lines of the page's text, or pieces of them, as one text: one cover for
 * all, that takes away only their letters.
 */
export async function coverForLines<L extends PageLine>(
  page: PDFPageProxy,
  chosen: readonly L[],
  lines: readonly L[],
  hidden: HideRequest<L>["hidden"],
  zoom: number,
): Promise<PageCover | null> {
  try {
    const hide = { lines: chosen, objects: [] };
    return (await coversFor(page, { hide, lines, hidden, zoom, together: true })).lines[0] ?? null;
  } catch (error) {
    logError("The page behind the text could not be drawn:", error);
    return null;
  }
}

const load = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("A part of the page could not be drawn."));
    image.src = src;
  });

/**
 * A picture or drawing of the page on its own, as sharp as it is there, with nothing behind or in
 * front of it. `over` are the covers of text inside a picture that was replaced: they go with it.
 */
export async function pictureOfObject(
  page: PDFPageProxy,
  object: PageObject,
  over: readonly PageCoverPart[] = [],
): Promise<{ src: string; box: Box } | null> {
  const box: Box = object.pictures.length > 0 ? object.box : padBox(object.box, 1);
  const [wide, high] = [box[2] - box[0], box[3] - box[1]];
  let wanted = 6;
  if (object.pictures.length > 0) {
    wanted = Math.max(2, Math.min(6, await densityOf(page, object)));
  }
  const limit = Math.min(
    wanted,
    5000 / Math.max(wide, high),
    Math.sqrt(MOST_PIXELS / (wide * high)),
  );
  // A whole number of pixels, so a picture has no half-covered edge.
  const width = Math.max(1, Math.round(wide * limit));
  const scale = width / wide;
  const height = Math.max(1, Math.round(high * scale));
  const chosen = filterOf(new Set<PageLine>(), [], [object]);
  const pixels = await drawArea(
    page,
    { box, scale, width, height },
    object.note !== undefined,
    {
      letter: (point) => !chosen.letter(point),
      picture: (place) => !chosen.picture(place),
      paint: (index) => !chosen.paint(index),
      note: (id) => !chosen.note(id),
    },
    true,
  );
  const { data } = pixels;
  let seen = false;
  let solid = object.pictures.length > 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const alpha = data[(y * width + x) * 4 + 3];
      if (alpha > 0) seen = true;
      const edge = x === 0 || y === 0 || x === width - 1 || y === height - 1;
      if (alpha < 255 && !edge) solid = false;
    }
  }
  if (!seen) return null;
  // The edges of a photo fall between two pixels.
  if (solid) for (let index = 3; index < data.length; index += 4) data[index] = 255;
  const canvas = canvasOf(pixels);
  const context = canvas.getContext("2d")!;
  for (const cover of over) {
    const toPixels = ([x1, y1, x2, y2]: Box): [number, number, number, number] => [
      (x1 - box[0]) * scale,
      (box[3] - y2) * scale,
      (x2 - x1) * scale,
      (y2 - y1) * scale,
    ];
    if (!cover.image) {
      context.fillStyle = cover.background;
      context.fillRect(...toPixels(cover.box));
      continue;
    }
    context.save();
    if (cover.parts) {
      context.beginPath();
      for (const part of cover.parts) context.rect(...toPixels(part));
      context.clip();
    }
    context.drawImage(await load(cover.image), ...toPixels(cover.box));
    context.restore();
  }
  const src = solid ? canvas.toDataURL("image/jpeg", 0.93) : canvas.toDataURL("image/png");
  canvas.width = 0;
  return { src, box };
}

/** Pixels per point of the finest picture of an object. */
async function densityOf(page: PDFPageProxy, { pictures }: PageObject): Promise<number> {
  const { fnArray, argsArray } = await page.getOperatorList();
  return imageBoxes(fnArray, argsArray as unknown[][], IDENTITY, true).reduce(
    (most, { x, y, width, height, pixels }) =>
      pixels && pictures.some((box) => sameBox(box, [x, y, x + width, y + height]))
        ? Math.max(most, Math.sqrt((pixels[0] * pixels[1]) / (width * height)))
        : most,
    0,
  );
}
