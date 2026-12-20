import type { Box, Point } from "./annotations";
import { logError } from "./log";
import {
  inkReach,
  isPlainBackground,
  mainColor,
  paintOutText,
  sampleTextColors,
} from "./pageColors";
import type { Pixels } from "./pageColors";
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
  /** Nothing can be seen of the line, such as old text under an edit that was saved. */
  hidden: boolean;
  /** Some of the line's pieces can be seen and others not: they are lines of their own. */
  partlyHidden: boolean;
  /** The same without the PDF's own highlights and comments, which are drawn over saved pages. */
  saved?: Backdrop;
}

/** The parts of a pdf.js glyph used here. */
export interface PageGlyph {
  width: number;
  isSpace?: boolean;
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
  erased: (along: number) => boolean,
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
    return erased(start * scale) ? (-advance * 1000) / fontSize : glyph;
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

/** The parts of pdf.js's drawing object used to leave letters out; not part of its public API. */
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
  beginGroup: (group: { matrix?: number[] }) => void;
  endGroup: (group: unknown) => void;
}

/** Make a drawing leave out the letters that start at the points `erased` picks (in pixels). */
function leaveOutLetters(drawing: Drawing, erased: (x: number, y: number) => boolean) {
  const { showText, beginGroup, endGroup } = drawing;
  // Transparency groups are drawn on a canvas of their own that starts at another corner.
  const corners: Point[] = [[0, 0]];
  const startGroup: Drawing["beginGroup"] = function (this: Drawing, group) {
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
    const canvas = this.ctx;
    endGroup.call(this, group);
    if (this.ctx !== canvas) corners.pop();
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
    const kept = withoutGlyphs(glyphs, current, (along) => {
      const x = current.x + along;
      return erased(
        matrix.a * x + matrix.c * y + matrix.e + left,
        matrix.b * x + matrix.d * y + matrix.f + top,
      );
    });
    showText.call(this, kept);
  };
  // pdf.js runs its steps by number, and some steps call others by name.
  const { OPS } = pdfjsLib;
  Object.assign(drawing, {
    showText: show,
    [OPS.showText]: show,
    beginGroup: startGroup,
    [OPS.beginGroup]: startGroup,
    endGroup: finishGroup,
    [OPS.endGroup]: finishGroup,
  });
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

/** Draw an area of the upright page, leaving out the letters that start at `erased` points. */
async function drawArea(
  page: PDFPageProxy,
  area: Area,
  withNotes: boolean,
  erased?: (point: Point) => boolean,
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
  });
  if (erased) {
    let ready = false;
    task.onContinue = (next: () => void) => {
      // Called before the first step is drawn, and again between later ones.
      const drawing = ready ? undefined : drawingOf(page, task);
      if (drawing) {
        ready = true;
        leaveOutLetters(drawing, (x, y) => {
          const [px, py] = viewport.convertToPdfPoint(x, y);
          return erased([px, py]);
        });
      }
      next();
    };
  }
  await task.promise;
  return context.getImageData(0, 0, area.width, area.height);
}

function pictureOf(pixels: ImageData): string {
  const canvas = document.createElement("canvas");
  canvas.width = pixels.width;
  canvas.height = pixels.height;
  canvas.getContext("2d")!.putImageData(pixels, 0, 0);
  return canvas.toDataURL("image/png");
}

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

/**
 * How to hide a line of the page's text so that only its letters go. `lines` are all lines of the
 * page, and `replaced` those that other edits have hidden already. `zoom` is the number of pixels
 * per point on screen.
 */
export async function coverForLine<L extends PageLine>(
  page: PDFPageProxy,
  line: L,
  lines: readonly L[],
  replaced: readonly L[],
  zoom: number,
): Promise<PageCover | null> {
  try {
    const [x1, y1, x2, y2] = line.box;
    // Room for letters that reach out of the line, such as long swashes and Bangla vowel signs.
    const room = line.fontSize * 0.4;
    const ahead = BENGALI.test(line.text) ? line.fontSize * 1.5 : room;
    const wanted = Math.max(6, zoom);
    const scale = Math.min(wanted, 6000 / (x2 - x1 + room + ahead), 2000 / (y2 - y1 + 2 * room));
    const width = Math.ceil((x2 - x1 + room + ahead) * scale);
    const height = Math.ceil((y2 - y1 + 2 * room) * scale);
    const left = x1 - room;
    const top = y2 + room;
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

    const gone = new Set([line, ...replaced].flatMap((item) => withCopies(item, lines)));
    const own = new Set(withCopies(line, lines));
    const others = new Set([...gone].filter((item) => !own.has(item)));
    const without = (set: ReadonlySet<L>) => (point: Point) => {
      const owner = lineOfLetter(point, lines);
      return owner !== undefined && set.has(owner);
    };

    const lineBox = toPixels(line.box);
    const draw = async (withNotes: boolean) => {
      const before = await drawArea(page, area, withNotes, without(others));
      const after = await drawArea(page, area, withNotes, without(gone));
      let parts = changedParts(before, after, 2);
      if (parts.length) return { before, after, parts, painted: false };
      // The letters are part of a picture, or drawn as shapes: paint them out.
      const { background } = sampleTextColors(cropped(before, lineBox));
      const beside: Box = [lineBox[2], lineBox[1], width, lineBox[3]];
      const reach =
        BENGALI.test(line.text) && beside[2] > beside[0]
          ? inkReach(cropped(before, beside), background, Math.ceil(line.fontSize * 0.15 * scale))
          : 0;
      const box: Box = [lineBox[0], lineBox[1], lineBox[2] + reach, lineBox[3]];
      const area2 = cropped(before, box);
      const painted = new ImageData(paintOutLetters(area2), area2.width, area2.height);
      for (let y = 0; y < painted.height; y += 1) {
        const from = y * painted.width * 4;
        after.data.set(
          painted.data.subarray(from, from + painted.width * 4),
          ((y + box[1]) * width + box[0]) * 4,
        );
      }
      parts = changedParts(before, after, 0);
      return { before, after, parts, painted: true };
    };

    const shown = await draw(true);
    // The whole line and every letter of it, also those that reach out of its box.
    const whole = shown.parts.reduce<Box>(
      (box, part) => [
        Math.min(box[0], part[0]),
        Math.min(box[1], part[1]),
        Math.max(box[2], part[2]),
        Math.max(box[3], part[3]),
      ],
      lineBox,
    );
    const backdrop = ({ after, parts }: typeof shown): Backdrop => {
      const clean = cropped(after, whole);
      const background = mainColor(clean);
      if (isOneColour(clean)) return { background };
      return { background, image: pictureOf(clean), parts: parts.map(toPage) };
    };
    const result: PageCover = {
      ...backdrop(shown),
      cover: toPage(whole),
      text: sampleTextColors(cropped(shown.before, lineBox)).text,
      painted: shown.painted,
      hidden: shown.painted && (shown.parts.length === 0 || hasLineOver(line, lines)),
      partlyHidden: !shown.painted && hasUnseenPiece(line, lines, shown.parts.map(toPage)),
    };
    if (await hasNotesOver(page, result.cover)) result.saved = backdrop(await draw(false));
    return result;
  } catch (error) {
    logError("The page behind a line of text could not be drawn:", error);
    return null;
  }
}
