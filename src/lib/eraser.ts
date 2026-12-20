import type { InkAnnotation, Point } from "./annotations";

/** What the eraser takes away: the part it moves over, or the whole line it touches. */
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
  const away = (t: number) => distance(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, a, b);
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
