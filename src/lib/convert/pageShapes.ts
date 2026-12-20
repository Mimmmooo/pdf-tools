import { pdfjsLib } from "../pdfjs";
import type { Segment } from "./ruledTables";

export type Matrix = [number, number, number, number, number, number];

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

export const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

export const apply = (m: Matrix, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];

/**
 * From a page's own units to the page as it is shown: turned upright, measured from the bottom
 * left corner. `transform` is that of the viewport at scale 1, whose y points down.
 */
export const shownMatrix = (transform: number[], height: number): Matrix => [
  transform[0],
  -transform[1],
  transform[2],
  -transform[3],
  transform[4],
  height - transform[5],
];

const hex = (value: number) =>
  Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, "0");

/** The colour argument of a pdf.js colour operation as #rrggbb. */
export function operationColor(args: unknown[]): string | undefined {
  if (typeof args[0] === "string" && /^#[0-9a-f]{6}$/i.test(args[0])) return args[0].toLowerCase();
  if (args.length >= 3 && args.slice(0, 3).every((value) => typeof value === "number")) {
    return `#${hex(args[0] as number)}${hex(args[1] as number)}${hex(args[2] as number)}`;
  }
  return undefined;
}

/** A painted shape: where it is, and whether it is more than a box or straight rule. */
export interface PageShape {
  x: number;
  /** Bottom edge. */
  y: number;
  width: number;
  height: number;
  /** Curved and slanted pieces. */
  free: number;
}

/** Straight horizontal and vertical lines, and all shapes, that a page paints. */
export function readShapes(
  fnArray: number[],
  argsArray: unknown[][],
  base: Matrix = IDENTITY,
): { segments: Segment[]; shapes: PageShape[] } {
  const { OPS } = pdfjsLib;
  const strokes = new Set<number>([OPS.stroke, OPS.closeStroke]);
  const fills = new Set<number>([OPS.fill, OPS.eoFill]);
  const both = new Set<number>([
    OPS.fillStroke,
    OPS.eoFillStroke,
    OPS.closeFillStroke,
    OPS.closeEOFillStroke,
  ]);
  const segments: Segment[] = [];
  const shapes: PageShape[] = [];
  interface State {
    ctm: Matrix;
    stroke: string;
    fill: string;
  }
  let state: State = { ctm: base, stroke: "#000000", fill: "#000000" };
  const stack: State[] = [];
  /** The current path as straight edges and closed boxes, in page units. */
  let edges: Array<[number, number, number, number]> = [];
  let boxes: Array<[number, number, number, number]> = [];
  let free = 0;
  let bounds: [number, number, number, number] | null = null;

  const add = (x1: number, y1: number, x2: number, y2: number, color: string) => {
    const [dx, dy] = [Math.abs(x2 - x1), Math.abs(y2 - y1)];
    if (dy <= 0.8 && dx >= 3) {
      segments.push({
        across: true,
        at: (y1 + y2) / 2,
        from: Math.min(x1, x2),
        to: Math.max(x1, x2),
        color,
      });
    } else if (dx <= 0.8 && dy >= 3) {
      segments.push({
        across: false,
        at: (x1 + x2) / 2,
        from: Math.min(y1, y2),
        to: Math.max(y1, y2),
        color,
      });
    }
  };
  const reset = () => {
    edges = [];
    boxes = [];
    free = 0;
    bounds = null;
  };
  const grow = (x: number, y: number) => {
    bounds = bounds
      ? [
          Math.min(bounds[0], x),
          Math.min(bounds[1], y),
          Math.max(bounds[2], x),
          Math.max(bounds[3], y),
        ]
      : [x, y, x, y];
  };

  const readPath = (args: unknown[]) => {
    reset();
    const ops = args[0];
    const coords = args[1] as ArrayLike<number> | undefined;
    if (!Array.isArray(ops) || typeof coords?.length !== "number") return;
    let at = 0;
    let start: [number, number] = [0, 0];
    let last: [number, number] = [0, 0];
    const next = () => {
      const point = apply(state.ctm, coords[at], coords[at + 1]);
      at += 2;
      grow(...point);
      return point;
    };
    const line = (to: [number, number]) => {
      edges.push([...last, ...to]);
      if (Math.abs(to[0] - last[0]) > 0.8 && Math.abs(to[1] - last[1]) > 0.8) free += 1;
      last = to;
    };
    for (const op of ops as number[]) {
      if (op === OPS.rectangle) {
        const [x, y, width, height] = [coords[at], coords[at + 1], coords[at + 2], coords[at + 3]];
        at += 4;
        const a = apply(state.ctm, x, y);
        const b = apply(state.ctm, x + width, y + height);
        grow(...a);
        grow(...b);
        boxes.push([
          Math.min(a[0], b[0]),
          Math.min(a[1], b[1]),
          Math.max(a[0], b[0]),
          Math.max(a[1], b[1]),
        ]);
      } else if (op === OPS.moveTo) {
        start = last = next();
      } else if (op === OPS.lineTo) {
        line(next());
      } else if (op === OPS.curveTo) {
        next();
        next();
        last = next();
        free += 1;
      } else if (op === OPS.curveTo2 || op === OPS.curveTo3) {
        next();
        last = next();
        free += 1;
      } else if (op === OPS.closePath) {
        if (last[0] !== start[0] || last[1] !== start[1]) line(start);
      }
    }
  };

  const paint = (filled: boolean, stroked: boolean) => {
    if (!bounds) return;
    const [x1, y1, x2, y2] = bounds;
    shapes.push({ x: x1, y: y1, width: x2 - x1, height: y2 - y1, free });
    if (stroked) {
      for (const edge of edges) add(...edge, state.stroke);
      for (const [left, bottom, right, top] of boxes) {
        add(left, bottom, right, bottom, state.stroke);
        add(left, top, right, top, state.stroke);
        add(left, bottom, left, top, state.stroke);
        add(right, bottom, right, top, state.stroke);
      }
    } else if (filled) {
      // Many programs draw table borders as thin filled boxes.
      const bars = boxes.length > 0 ? boxes : free === 0 ? [bounds] : [];
      for (const [left, bottom, right, top] of bars) {
        const [width, height] = [right - left, top - bottom];
        if (height < 4 && width > height * 2) {
          add(left, (bottom + top) / 2, right, (bottom + top) / 2, state.fill);
        } else if (width < 4 && height > width * 2) {
          add((left + right) / 2, bottom, (left + right) / 2, top, state.fill);
        }
      }
    }
  };

  fnArray.forEach((fn, index) => {
    const args = argsArray[index] ?? [];
    if (fn === OPS.save) stack.push({ ...state });
    else if (fn === OPS.restore || fn === OPS.paintFormXObjectEnd) state = stack.pop() ?? state;
    else if (fn === OPS.transform) {
      state = { ...state, ctm: multiply(state.ctm, args as unknown as Matrix) };
    } else if (fn === OPS.paintFormXObjectBegin) {
      stack.push({ ...state });
      const matrix = args[0] as Matrix | null;
      if (Array.isArray(matrix) && matrix.length === 6) {
        state = { ...state, ctm: multiply(state.ctm, matrix) };
      }
    } else if (fn === OPS.setStrokeRGBColor) {
      state = { ...state, stroke: operationColor(args) ?? state.stroke };
    } else if (fn === OPS.setFillRGBColor) {
      state = { ...state, fill: operationColor(args) ?? state.fill };
    } else if (fn === OPS.constructPath) readPath(args);
    else if (strokes.has(fn)) {
      paint(false, true);
      reset();
    } else if (fills.has(fn)) {
      paint(true, false);
      reset();
    } else if (both.has(fn)) {
      paint(true, true);
      reset();
    } else if (fn === OPS.endPath) reset();
  });
  return { segments, shapes };
}

/** A picture on a page, in points. */
export interface PlacedPicture {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Its own width and height in pixels, when known. */
  pixels?: [number, number];
}

/**
 * Where the page's pictures are drawn, in PDF units, from its drawing operations. `masks` adds
 * one-colour pictures, which black and white scans often are.
 */
export function imageBoxes(
  fnArray: number[],
  argsArray: unknown[][],
  base: Matrix,
  masks = false,
): PlacedPicture[] {
  const OPS = pdfjsLib.OPS;
  const stack: Matrix[] = [];
  let ctm = base;
  const boxes: PlacedPicture[] = [];
  const place = (size?: { width?: number; height?: number }) => {
    const corners = [apply(ctm, 0, 0), apply(ctm, 1, 0), apply(ctm, 0, 1), apply(ctm, 1, 1)];
    const xs = corners.map(([x]) => x);
    const ys = corners.map(([, y]) => y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    boxes.push({
      x,
      y,
      width: Math.max(...xs) - x,
      height: Math.max(...ys) - y,
      ...(size?.width && size.height && { pixels: [size.width, size.height] as [number, number] }),
    });
  };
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
        place({ width: args[1] as number, height: args[2] as number });
        break;
      case OPS.paintInlineImageXObject:
        place(args[0] as { width?: number; height?: number });
        break;
      case OPS.paintImageXObjectRepeat:
        place();
        break;
      case OPS.paintImageMaskXObject:
        if (masks) place(args[0] as { width?: number; height?: number });
        break;
      default:
        break;
    }
  });
  return boxes;
}
