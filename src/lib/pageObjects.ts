import { normalizeBox, unionBoxes } from "./annotations";
import type { Box, Point } from "./annotations";
import { IDENTITY, apply, multiply, operationColor } from "./convert/pageShapes";
import type { Matrix } from "./convert/pageShapes";
import { COVER_MARK } from "./pdf/coverMark";
import { pdfjsLib } from "./pdfjs";

/**
 * The pictures and drawings that a PDF's page already has, as things that "Select and move" can
 * take hold of. Lines of text come from `textRuns`.
 */
export interface PageObject {
  /** The same each time the page is read, so edits that were kept still find their original. */
  id: string;
  box: Box;
  /** Higher ones are drawn later, over the others. */
  order: number;
  /** Pictures: the whole of each one drawn, also where it is cut off. */
  pictures: Box[];
  /** Drawings: which of the page's painting steps make it, counted from 0. */
  paints: number[];
  /** Text that runs sideways or at a slant, which moves as a picture. */
  letters?: SlantedText;
  /** The number of a highlight, comment or the like, which are drawn over the page. */
  note?: string;
  /** Where it can be clicked: areas, and lines of some width. */
  areas: Box[];
  lines: Array<[from: Point, to: Point, width: number]>;
}

/** A line of text at an angle: its start, its direction (one point long), length and size. */
export interface SlantedText {
  start: Point;
  along: Point;
  length: number;
  size: number;
}

const areaOf = ([x1, y1, x2, y2]: Box) => Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
const common = (a: Box, b: Box): Box => [
  Math.max(a[0], b[0]),
  Math.max(a[1], b[1]),
  Math.min(a[2], b[2]),
  Math.min(a[3], b[3]),
];
const touch = (a: Box, b: Box, slack: number) =>
  a[0] < b[2] + slack && b[0] < a[2] + slack && a[1] < b[3] + slack && b[1] < a[3] + slack;

/** Whether most of one box lies in another. */
export const liesIn = (box: Box, area: Box) => {
  const x = (box[0] + box[2]) / 2;
  const y = (box[1] + box[3]) / 2;
  return x > area[0] && x < area[2] && y > area[1] && y < area[3] && areaOf(box) <= areaOf(area);
};

/** This much of the page or more is its background, not something on it. */
const BACKGROUND = 0.85;
/** Drawings with more parts than this, such as maps, are taken as one. */
const MOST_PARTS = 2500;

/** The operations that paint a path or a colour gradient, in pdf.js's numbers. */
export function paintingOps(): Set<number> {
  const { OPS } = pdfjsLib;
  return new Set([
    OPS.stroke,
    OPS.closeStroke,
    OPS.fill,
    OPS.eoFill,
    OPS.fillStroke,
    OPS.eoFillStroke,
    OPS.closeFillStroke,
    OPS.closeEOFillStroke,
    OPS.shadingFill,
  ]);
}

interface Part {
  box: Box;
  /** The place in the drawing operations. */
  order: number;
  paint: number;
  filled: boolean;
  /** White and without a border: not to be seen on white paper. */
  white: boolean;
  lines: PageObject["lines"];
}

/** A picture as the page paints it. */
export interface PaintedPicture {
  whole: Box;
  /** What can be seen of it, inside what cuts it off. */
  box: Box;
  order: number;
  /** Where its pixels go: the square from 0 to 1 is the whole picture. */
  matrix: Matrix;
  /** The name pdf.js gives its pixels, or the pixels themselves. */
  image: unknown;
  /** Painted see-through, blended with what lies under it, or only as a shape in one colour. */
  clear: boolean;
}

interface Read {
  pictures: PaintedPicture[];
  parts: Part[];
  covers: Array<{ box: Box; order: number }>;
}

/** Everything but text that a page paints, with what is cut off left out. */
function readPage(fnArray: number[], argsArray: unknown[][], page: Box): Read {
  const { OPS } = pdfjsLib;
  const painting = paintingOps();
  const unfilled = new Set<number>([OPS.stroke, OPS.closeStroke]);
  const unstroked = new Set<number>([OPS.fill, OPS.eoFill, OPS.shadingFill]);
  interface State {
    ctm: Matrix;
    clip: Box;
    fill: string | undefined;
    width: number;
    /** How much of what is painted now covers what lies under it, and whether it is blended
     * with it or cut out by a soft mask. */
    alpha: number;
    blend: boolean;
    softMask: boolean;
  }
  let state: State = {
    ctm: IDENTITY,
    clip: page,
    fill: "#000000",
    width: 1,
    alpha: 1,
    blend: false,
    softMask: false,
  };
  const stack: State[] = [];
  const marks: boolean[] = [];
  const result: Read = { pictures: [], parts: [], covers: [] };
  let edges: Array<[Point, Point]> = [];
  let path: Box | null = null;
  let clipping = false;
  let paint = -1;
  /** Inside the drawing of a mask, or of a comment: neither is on the page itself. */
  let mask = 0;
  let note = false;

  const readPath = (args: unknown[]) => {
    edges = [];
    path = null;
    const ops = args[0];
    const coords = args[1] as ArrayLike<number> | undefined;
    if (!Array.isArray(ops) || typeof coords?.length !== "number") return;
    let at = 0;
    let start: Point = [0, 0];
    let last: Point = [0, 0];
    const points: Box[] = [];
    const next = (): Point => {
      const point = apply(state.ctm, coords[at], coords[at + 1]);
      at += 2;
      return point;
    };
    const seen = ([x, y]: Point) => points.push([x, y, x, y]);
    const line = (to: Point) => {
      edges.push([last, to]);
      seen(last);
      seen(to);
      last = to;
    };
    const curve = (one: Point, two: Point, to: Point) => {
      const from = last;
      for (let step = 1; step <= 8; step += 1) {
        const t = step / 8;
        const s = 1 - t;
        const along = (axis: 0 | 1) =>
          s * s * s * from[axis] +
          3 * s * s * t * one[axis] +
          3 * s * t * t * two[axis] +
          t * t * t * to[axis];
        line([along(0), along(1)]);
      }
    };
    for (const op of ops as number[]) {
      if (op === OPS.rectangle) {
        const [x, y, width, height] = [coords[at], coords[at + 1], coords[at + 2], coords[at + 3]];
        at += 4;
        start = last = apply(state.ctm, x, y);
        line(apply(state.ctm, x + width, y));
        line(apply(state.ctm, x + width, y + height));
        line(apply(state.ctm, x, y + height));
        line(start);
      } else if (op === OPS.moveTo) start = last = next();
      else if (op === OPS.lineTo) line(next());
      else if (op === OPS.curveTo) curve(next(), next(), next());
      else if (op === OPS.curveTo2) {
        const [two, to] = [next(), next()];
        curve(last, two, to);
      } else if (op === OPS.curveTo3) {
        const [one, to] = [next(), next()];
        curve(one, to, to);
      } else if (op === OPS.closePath && (last[0] !== start[0] || last[1] !== start[1])) {
        line(start);
      }
    }
    if (points.length > 0) path = unionBoxes(points);
  };
  const endPath = () => {
    if (clipping && path) state = { ...state, clip: common(state.clip, path) };
    clipping = false;
    edges = [];
    path = null;
  };
  const covering = () => marks.includes(true);

  const addPicture = (matrix: Matrix, order: number, image: unknown, shape: boolean) => {
    if (mask || note) return;
    const corners = [
      apply(matrix, 0, 0),
      apply(matrix, 1, 0),
      apply(matrix, 0, 1),
      apply(matrix, 1, 1),
    ];
    const whole = unionBoxes(corners.map(([x, y]): Box => [x, y, x, y]));
    const box = common(whole, state.clip);
    if (covering()) result.covers.push({ box, order });
    else if (box[2] - box[0] >= 3 && box[3] - box[1] >= 3) {
      result.pictures.push({
        whole,
        box,
        order,
        matrix,
        image,
        clear: state.alpha < 0.98 || state.blend || state.softMask || shape,
      });
    }
  };
  const addPart = (fn: number, order: number) => {
    if (mask || note) return;
    const stroked = !unstroked.has(fn);
    const filled = !unfilled.has(fn);
    const scale = Math.sqrt(Math.abs(state.ctm[0] * state.ctm[3] - state.ctm[1] * state.ctm[2]));
    const width = Math.max(0.2, state.width * scale);
    const shape = fn === OPS.shadingFill ? state.clip : path;
    if (!shape) return;
    const pad = stroked ? width / 2 : 0;
    const box = common(
      [shape[0] - pad, shape[1] - pad, shape[2] + pad, shape[3] + pad],
      state.clip,
    );
    if (box[2] <= box[0] || box[3] <= box[1]) return;
    if (covering()) {
      result.covers.push({ box, order });
      return;
    }
    result.parts.push({
      box,
      order,
      paint,
      filled,
      white: filled && !stroked && state.fill === "#ffffff",
      lines: filled ? [] : edges.map(([from, to]) => [from, to, width]),
    });
  };

  fnArray.forEach((fn, index) => {
    const args = argsArray[index] ?? [];
    if (painting.has(fn)) {
      paint += 1;
      addPart(fn, index);
      if (fn !== OPS.shadingFill) endPath();
      return;
    }
    switch (fn) {
      case OPS.beginAnnotation:
        note = true;
        break;
      case OPS.endAnnotation:
        note = false;
        break;
      case OPS.save:
        stack.push(state);
        break;
      case OPS.restore:
      case OPS.paintFormXObjectEnd:
        state = stack.pop() ?? state;
        break;
      case OPS.transform:
        state = { ...state, ctm: multiply(state.ctm, args as unknown as Matrix) };
        break;
      case OPS.paintFormXObjectBegin: {
        stack.push(state);
        const [matrix, bbox] = args as [Matrix | null, Box | null];
        if (Array.isArray(matrix) && matrix.length === 6) {
          state = { ...state, ctm: multiply(state.ctm, matrix) };
        }
        if (bbox?.length === 4) {
          const corners = [
            [bbox[0], bbox[1]],
            [bbox[2], bbox[1]],
            [bbox[0], bbox[3]],
            [bbox[2], bbox[3]],
          ].map(([x, y]) => apply(state.ctm, x, y));
          const shown = unionBoxes(corners.map(([x, y]): Box => [x, y, x, y]));
          state = { ...state, clip: common(state.clip, shown) };
        }
        break;
      }
      case OPS.beginGroup:
        if (mask || (args[0] as { smask?: unknown } | undefined)?.smask) mask += 1;
        break;
      case OPS.endGroup:
        if (mask) mask -= 1;
        break;
      case OPS.setFillRGBColor:
        state = { ...state, fill: operationColor(args) };
        break;
      case OPS.setFillColorN:
        state = { ...state, fill: undefined };
        break;
      case OPS.setLineWidth:
        state = { ...state, width: args[0] as number };
        break;
      case OPS.constructPath:
        readPath(args);
        break;
      case OPS.clip:
      case OPS.eoClip:
        clipping = true;
        break;
      case OPS.endPath:
        endPath();
        break;
      case OPS.beginMarkedContent:
      case OPS.beginMarkedContentProps: {
        const tag = args[0] as string | { name?: string } | undefined;
        marks.push((typeof tag === "string" ? tag : tag?.name) === COVER_MARK);
        break;
      }
      case OPS.endMarkedContent:
        marks.pop();
        break;
      case OPS.setGState:
        for (const [key, value] of (args[0] ?? []) as Array<[string, unknown]>) {
          if (key === "ca" && typeof value === "number") state = { ...state, alpha: value };
          else if (key === "BM") state = { ...state, blend: value !== "source-over" };
          else if (key === "SMask") state = { ...state, softMask: Boolean(value) };
        }
        break;
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject:
      case OPS.paintImageMaskXObject:
        addPicture(state.ctm, index, args[0], fn === OPS.paintImageMaskXObject);
        break;
      default:
        break;
    }
  });
  return result;
}

/** Strips and tiles that make up one picture: side by side, with an edge of the same length. */
function tiles(a: Box, b: Box): boolean {
  if (!touch(a, b, 0.6)) return false;
  const same = (axis: 0 | 1) =>
    Math.abs(a[axis] - b[axis]) < 0.6 && Math.abs(a[axis + 2] - b[axis + 2]) < 0.6;
  const level = common(a, b);
  const over = Math.min(level[2] - level[0], level[3] - level[1]);
  return over < 1.5 && (same(0) || same(1));
}

/** Put the items together that `joined` links, directly or through others. */
function groups<T>(items: readonly T[], joined: (a: T, b: T) => boolean): T[][] {
  const found: T[][] = [];
  for (const item of items) {
    const near = found.filter((group) => group.some((other) => joined(other, item)));
    const all = [...near.flat(), item];
    for (const group of near) found.splice(found.indexOf(group), 1);
    found.push(all);
  }
  return found;
}

/** Whether a box lies well inside another, such as a drawing on a coloured panel. */
const within = (inner: Box, outer: Box) =>
  inner[0] > outer[0] + 1 &&
  inner[1] > outer[1] + 1 &&
  inner[2] < outer[2] - 1 &&
  inner[3] < outer[3] - 1;

/** The painted places of a part: its box, or the lines it is drawn with. */
const places = (part: Part): Box[] =>
  part.filled || part.lines.length === 0 || part.lines.length > 60
    ? [part.box]
    : part.lines.map(([from, to, width]) => {
        const [x1, y1, x2, y2] = normalizeBox(...from, ...to);
        return [x1 - width / 2, y1 - width / 2, x2 + width / 2, y2 + width / 2];
      });

/** Whether two shapes belong to the same drawing: they touch, and neither stands on the other. */
function sameDrawing(a: Part & { places: Box[] }, b: Part & { places: Box[] }): boolean {
  if (!touch(a.box, b.box, 1)) return false;
  if ((a.filled && within(b.box, a.box)) || (b.filled && within(a.box, b.box))) return false;
  return a.places.some((one) => b.places.some((other) => touch(one, other, 1)));
}

const key = (box: Box) => box.map((value) => Math.round(value)).join("_");

/** The pictures and drawings of a page that can be moved, the topmost last. */
export function findPageObjects(
  pageNumber: number,
  fnArray: number[],
  argsArray: unknown[][],
  view: Box,
): PageObject[] {
  const { pictures, parts, covers } = readPage(fnArray, argsArray, view);
  const large = (box: Box) => areaOf(box) >= areaOf(view) * BACKGROUND;
  // Under what an earlier edit was covered with.
  const hidden = (box: Box, order: number) =>
    covers.some(
      (cover) =>
        cover.order > order && areaOf(common(cover.box, box)) >= areaOf(box) * 0.95 && areaOf(box),
    );
  const objects: Array<Omit<PageObject, "id">> = [];

  const shown = pictures.filter((picture) => !hidden(picture.box, picture.order));
  const apart = shown.length > 1000 ? [] : groups(shown, (a, b) => tiles(a.box, b.box));
  for (const group of apart) {
    const box = unionBoxes(group.map((picture) => picture.box));
    if (large(box)) continue;
    objects.push({
      box,
      order: Math.max(...group.map((picture) => picture.order)),
      pictures: group.map((picture) => picture.whole),
      paints: [],
      areas: [box],
      lines: [],
    });
  }

  const under: Box[] = pictures.map((picture) => picture.box);
  const visible: Array<Part & { places: Box[] }> = [];
  for (const part of parts) {
    if (hidden(part.box, part.order)) continue;
    const unseen = part.white && !under.some((box) => touch(box, part.box, 0));
    if (!unseen) {
      under.push(part.box);
      if (!large(part.box)) visible.push({ ...part, places: places(part) });
    }
  }
  const drawings = visible.length > MOST_PARTS ? [visible] : groups(visible, sameDrawing);
  for (const group of drawings) {
    const box = unionBoxes(group.map((part) => part.box));
    if (large(box)) continue;
    objects.push({
      box,
      order: Math.max(...group.map((part) => part.order)),
      pictures: [],
      paints: group.map((part) => part.paint).sort((a, b) => a - b),
      areas: group.filter((part) => part.filled || !part.lines.length).map((part) => part.box),
      lines: group.flatMap((part) => part.lines),
    });
  }

  objects.sort((a, b) => a.order - b.order);
  const used = new Map<string, number>();
  return objects.map((object) => {
    const kind = object.pictures.length ? "picture" : "drawing";
    const name = `page-${pageNumber}-${kind}-${key(object.box)}`;
    const count = used.get(name) ?? 0;
    used.set(name, count + 1);
    return { id: count ? `${name}-${count}` : name, ...object };
  });
}

/** The pictures a page paints, not counting those of earlier edits, in the order it paints them. */
export const paintedPictures = (
  fnArray: number[],
  argsArray: unknown[][],
  view: Box,
): PaintedPicture[] => readPage(fnArray, argsArray, view).pictures;

/** Where earlier edits that were saved have covered the page. */
export const coverBoxes = (fnArray: number[], argsArray: unknown[][], view: Box): Box[] =>
  readPage(fnArray, argsArray, view).covers.map((cover) => cover.box);

/** A line of text that is not upright, as something that moves as a picture. */
export function slantedObject(
  pageNumber: number,
  transform: number[],
  length: number,
): PageObject | null {
  const [a, b, c, d, x, y] = transform;
  const size = Math.hypot(c, d);
  const long = Math.hypot(a, b);
  if (!(size > 0) || !(long > 0) || !(length > 0)) return null;
  const along: Point = [a / long, b / long];
  const up: Point = [c / size, d / size];
  const corner = (forward: number, above: number): Box => {
    const px = x + along[0] * forward + up[0] * above;
    const py = y + along[1] * forward + up[1] * above;
    return [px, py, px, py];
  };
  const [below, above] = [-0.35 * size, 1.1 * size];
  const box = unionBoxes([
    corner(0, below),
    corner(length, below),
    corner(0, above),
    corner(length, above),
  ]);
  return {
    id: `page-${pageNumber}-letters-${key(box)}`,
    box,
    order: Infinity,
    pictures: [],
    paints: [],
    letters: { start: [x, y], along, length, size },
    areas: [],
    lines: [
      [
        [x + up[0] * size * 0.35, y + up[1] * size * 0.35],
        [x + along[0] * length + up[0] * size * 0.35, y + along[1] * length + up[1] * size * 0.35],
        size,
      ],
    ],
  };
}

/** Comments that only lead somewhere or are filled in, not things on the page. */
const NOT_THINGS = new Set(["Link", "Widget", "Popup"]);

/** A highlight, comment, drawing or the like that the PDF keeps apart from its pages. */
export function noteObject(
  pageNumber: number,
  note: { id?: string; subtype?: string; rect?: number[]; hidden?: boolean; noView?: boolean },
): PageObject | null {
  const { id, rect } = note;
  // Only those with a number can be found again when the PDF is written.
  if (!id || !/^\d+R\d*$/.test(id) || NOT_THINGS.has(note.subtype ?? "")) return null;
  if (note.hidden || note.noView || rect?.length !== 4) return null;
  const box = normalizeBox(rect[0], rect[1], rect[2], rect[3]);
  if (areaOf(box) <= 0) return null;
  return {
    id: `page-${pageNumber}-note-${id}`,
    box,
    order: Infinity,
    pictures: [],
    paints: [],
    note: id,
    areas: [box],
    lines: [],
  };
}

/** Whether a letter that starts at `point` belongs to a line of slanted text. */
export function isLetterOf({ start, along, length, size }: SlantedText, [x, y]: Point): boolean {
  const [dx, dy] = [x - start[0], y - start[1]];
  const forward = dx * along[0] + dy * along[1];
  const aside = Math.abs(dy * along[0] - dx * along[1]);
  return forward > -size * 0.05 && forward < length - size * 0.02 && aside < size * 0.25;
}

function distanceToLine([x, y]: Point, [x1, y1]: Point, [x2, y2]: Point): number {
  const [dx, dy] = [x2 - x1, y2 - y1];
  const squared = dx * dx + dy * dy;
  const t = squared ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / squared)) : 0;
  return Math.hypot(x - x1 - t * dx, y - y1 - t * dy);
}

/** Whether a point is on something the object paints, within `tolerance` points. */
export function hitsObject(object: PageObject, point: Point, tolerance: number): boolean {
  const near = ([x1, y1, x2, y2]: Box) =>
    point[0] >= x1 - tolerance &&
    point[0] <= x2 + tolerance &&
    point[1] >= y1 - tolerance &&
    point[1] <= y2 + tolerance;
  return (
    near(object.box) &&
    (object.areas.some(near) ||
      object.lines.some(
        ([from, to, width]) => distanceToLine(point, from, to) <= width / 2 + tolerance,
      ))
  );
}
