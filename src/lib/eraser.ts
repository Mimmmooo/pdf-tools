import {
  arrowHead,
  normalizeBox,
  type Annotation,
  type Box,
  type ImageAnnotation,
  type InkAnnotation,
  type MarkupAnnotation,
  type Point,
  type ShapeAnnotation,
} from "./annotations";

/** What the eraser takes away: the part it moves over, or the whole item it touches. */
export type EraserMode = "part" | "line";

const distance = (x: number, y: number, [ax, ay]: Point, [bx, by]: Point) => {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
};

/** Halvings that place a cut far below what can be seen. */
const STEPS = 24;

/**
 * The stretch of the piece of line p–q that lies within `reach` of the eraser's way a–b, as
 * positions from 0 (p) to 1 (q); null when it does not come that close. The distance to a–b falls
 * and then rises along p–q, so there is one stretch at most.
 */
function touched(p: Point, q: Point, a: Point, b: Point, reach: number): [number, number] | null {
  return within((t) => distance(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, a, b), reach);
}

/**
 * The stretch of positions from 0 to 1 where `away` is at most `reach`; null when it is nowhere.
 * `away` must fall and then rise, so there is one stretch at most.
 */
function within(away: (t: number) => number, reach: number): [number, number] | null {
  let low = 0;
  let high = 1;
  for (let step = 0; step < STEPS * 2; step += 1) {
    const third = (high - low) / 3;
    if (away(low + third) <= away(high - third)) high -= third;
    else low += third;
  }
  const nearest = [0, 1, (low + high) / 2].reduce((one, other) =>
    away(other) < away(one) ? other : one,
  );
  if (away(nearest) > reach) return null;
  const edge = (outside: number) => {
    if (away(outside) <= reach) return outside;
    let inside = nearest;
    for (let step = 0; step < STEPS; step += 1) {
      const middle = (inside + outside) / 2;
      if (away(middle) <= reach) inside = middle;
      else outside = middle;
    }
    return inside;
  };
  return [edge(0), edge(1)];
}

function eraseStroke(
  stroke: number[],
  a: Point,
  b: Point,
  reach: number,
  mode: EraserMode,
): number[][] {
  // A dot.
  if (stroke.length <= 2) return distance(stroke[0], stroke[1], a, b) <= reach ? [] : [stroke];
  const pieces: number[][] = [];
  let piece: number[] = [stroke[0], stroke[1]];
  let cut = false;
  for (let index = 0; index + 3 < stroke.length; index += 2) {
    const p: Point = [stroke[index], stroke[index + 1]];
    const q: Point = [stroke[index + 2], stroke[index + 3]];
    const gap = touched(p, q, a, b, reach);
    if (!gap) {
      piece.push(...q);
      continue;
    }
    if (mode === "line") return [];
    cut = true;
    const at = (t: number): Point => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    if (gap[0] > 0) piece.push(...at(gap[0]));
    if (piece.length > 2) pieces.push(piece);
    piece = gap[1] < 1 ? [...at(gap[1]), ...q] : [...q];
  }
  if (!cut) return [stroke];
  if (piece.length > 2) pieces.push(piece);
  return pieces;
}

/**
 * A pen drawing after the eraser moved from `a` to `b`, `radius` points wide to each side. Gives
 * the same drawing when it was not touched, and null when nothing is left of it.
 */
export function eraseInk(
  ink: InkAnnotation,
  a: Point,
  b: Point,
  radius: number,
  mode: EraserMode,
): InkAnnotation | null {
  // The round ends of the line reach out by half its width.
  const reach = radius + ink.width / 2;
  const strokes = ink.strokes.flatMap((stroke) => eraseStroke(stroke, a, b, reach, mode));
  if (strokes.length === 0) return null;
  const same =
    strokes.length === ink.strokes.length &&
    strokes.every((stroke, index) => stroke === ink.strokes[index]);
  return same ? ink : { ...ink, strokes };
}

/** Whether the pieces of line p–q and a–b cross. */
function cross(p: Point, q: Point, a: Point, b: Point): boolean {
  const side = (o: Point, u: Point, v: Point) =>
    (u[0] - o[0]) * (v[1] - o[1]) - (u[1] - o[1]) * (v[0] - o[0]);
  const [d1, d2] = [side(a, b, p), side(a, b, q)];
  const [d3, d4] = [side(p, q, a), side(p, q, b)];
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** How far apart the pieces of line p–q and a–b come. */
function apart(p: Point, q: Point, a: Point, b: Point): number {
  if (cross(p, q, a, b)) return 0;
  return Math.min(
    distance(p[0], p[1], a, b),
    distance(q[0], q[1], a, b),
    distance(a[0], a[1], p, q),
    distance(b[0], b[1], p, q),
  );
}

/** How far the eraser's way a–b comes to the box: 0 when it goes into it. */
function toBox([x1, y1, x2, y2]: Box, a: Point, b: Point): number {
  const inside = ([x, y]: Point) => x >= x1 && x <= x2 && y >= y1 && y <= y2;
  if (inside(a) || inside(b)) return 0;
  const corners: Point[] = [
    [x1, y1],
    [x2, y1],
    [x2, y2],
    [x1, y2],
  ];
  return Math.min(...corners.map((corner, index) => apart(corner, corners[(index + 1) % 4], a, b)));
}

/** Points around an ellipse, close enough together that it looks as smooth as drawn. */
function ellipsePoints([x1, y1, x2, y2]: Box): number[] {
  const [cx, cy, rx, ry] = [(x1 + x2) / 2, (y1 + y2) / 2, (x2 - x1) / 2, (y2 - y1) / 2];
  const count = Math.max(24, Math.min(360, Math.ceil((Math.PI * (rx + ry)) / 2)));
  const points: number[] = [];
  for (let index = 0; index <= count; index += 1) {
    const angle = (index / count) * Math.PI * 2;
    points.push(cx + rx * Math.cos(angle), cy + ry * Math.sin(angle));
  }
  return points;
}

/** A shape as the same lines drawn with the pen, so a part of it can be erased. */
export function shapeAsInk(shape: ShapeAnnotation): InkAnnotation {
  const { id, page, color, width, from, to } = shape;
  const [x1, y1, x2, y2] = normalizeBox(from[0], from[1], to[0], to[1]);
  const strokes =
    shape.kind === "rectangle"
      ? [[x1, y1, x2, y1, x2, y2, x1, y2, x1, y1]]
      : shape.kind === "ellipse"
        ? [ellipsePoints([x1, y1, x2, y2])]
        : shape.kind === "line"
          ? [[...from, ...to]]
          : (() => {
              const [one, other] = arrowHead(from, to, width);
              return [
                [...from, ...to],
                [...one, ...to, ...other],
              ];
            })();
  return { id, page, color, width, kind: "ink", strokes };
}

/** Where the mark is seen in one of its boxes: all of it for a highlight, its line otherwise. */
function markBand(kind: MarkupAnnotation["kind"], [x1, y1, x2, y2]: Box): Box {
  if (kind === "highlight") return [x1, y1, x2, y2];
  const height = y2 - y1;
  const thickness = Math.max(0.6, height * 0.07);
  const y = kind === "underline" ? y1 + thickness : y1 + height * 0.45;
  return [x1, y - thickness / 2, x2, y + thickness / 2];
}

/** Pieces narrower than this, in points, are left out. */
const SLIVER = 0.25;

function eraseMarkup(
  markup: MarkupAnnotation,
  a: Point,
  b: Point,
  reach: number,
  mode: EraserMode,
): MarkupAnnotation | null {
  let cut = false;
  const rects = markup.rects.flatMap((rect): Box[] => {
    const [x1, y1, x2, y2] = rect;
    const [, low, , high] = markBand(markup.kind, rect);
    const gap = within((t) => {
      const x = x1 + (x2 - x1) * t;
      return apart([x, low], [x, high], a, b);
    }, reach);
    if (!gap) return [rect];
    cut = true;
    const [left, right] = [x1 + (x2 - x1) * gap[0], x1 + (x2 - x1) * gap[1]];
    const pieces: Box[] = [];
    if (left - x1 > SLIVER) pieces.push([x1, y1, left, y2]);
    if (x2 - right > SLIVER) pieces.push([right, y1, x2, y2]);
    return pieces;
  });
  if (!cut) return markup;
  if (mode === "line" || rects.length === 0) return null;
  return { ...markup, rects };
}

/**
 * A picture added to the page, whose pixels the eraser can take away. One taken off the page
 * only when `placed` says the user had added it there.
 */
export const isErasablePicture = (
  item: Annotation,
  placed: (box: Box) => boolean = () => false,
): item is ImageAnnotation =>
  item.kind === "image" &&
  Boolean(item.src) &&
  !item.note &&
  (!item.lifted || (item.from !== undefined && placed(item.from)));

/** Whether the eraser moving from `a` to `b`, `radius` points wide to each side, touches the box. */
export const touchesBox = (box: Box, a: Point, b: Point, radius: number): boolean =>
  toBox(box, a, b) <= radius;

/**
 * An added item after the eraser moved from `a` to `b`, `radius` points wide to each side: pen
 * drawings, shapes and marks on text lose the part it moved over, or all of them for "line".
 * Gives the same item when it was not touched or cannot be erased this way, and null when nothing
 * is left of it. Pictures are erased pixel by pixel elsewhere, as that takes a while.
 */
export function eraseItem(
  item: Annotation,
  a: Point,
  b: Point,
  radius: number,
  mode: EraserMode,
): Annotation | null {
  switch (item.kind) {
    case "ink":
      return eraseInk(item, a, b, radius, mode);
    case "rectangle":
    case "ellipse":
    case "line":
    case "arrow": {
      const ink = shapeAsInk(item);
      const left = eraseInk(ink, a, b, radius, mode);
      if (left === ink) return item;
      // A shape is one thing: the whole of it goes, not only the side touched.
      return mode === "line" ? null : left;
    }
    case "highlight":
    case "underline":
    case "strikeout":
      return eraseMarkup(item, a, b, radius, mode);
    default:
      return item;
  }
}
