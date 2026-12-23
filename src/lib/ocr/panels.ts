import type { Pixels } from "../pageColors";
import type { Piece } from "./pieces";

/** Pixels taken together when looking for panels. */
const STEP = 2;
/** Neighbours that differ less than this in every colour are the same surface. */
const SMOOTH = 12;
/** All of a panel is this close to its colour, which may change evenly: shade, a gradient. */
const PLAIN = 20;
/** This share of its box a panel fills, with what stands on it; a leaning one a little less. */
const SOLID = 0.8;
/** The smallest button or table cell, in pixels. */
const SMALLEST = { width: 44, height: 24 };

/** Red, green and blue as they are at the picture's corner, and how they change along x and y. */
export type PanelColor = Array<[start: number, across: number, down: number]>;

/** Surfaces of one colour with something on them: buttons, table headers, boxes, the page. */
export interface Panels {
  columns: number;
  rows: number;
  /** For every `STEP` pixels the number of its panel, or -1. */
  of: Int32Array;
  colors: PanelColor[];
  /** The box around each panel, in pixels. */
  boxes: Piece[];
}

export const panelAt = ({ columns, rows, of }: Panels, x: number, y: number) =>
  of[Math.min(rows - 1, (y / STEP) | 0) * columns + Math.min(columns - 1, (x / STEP) | 0)];

interface Surface {
  id: number;
  cells: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
  /** Sums over the cells, for fitting the colour. */
  sums: Float64Array;
  color: PanelColor;
  spread: number;
}

/** The evenly changing colour that fits a surface best (least squares). */
function fitted(cells: number, sums: Float64Array): PanelColor {
  const [x, y, xx, yy, xy] = sums;
  const [mx, my] = [x / cells, y / cells];
  const [vx, vy, vxy] = [xx / cells - mx * mx, yy / cells - my * my, xy / cells - mx * my];
  const scale = vx * vy - vxy * vxy;
  return [0, 1, 2].map((channel) => {
    const [c, cx, cy] = sums.subarray(5 + channel * 3);
    const mean = c / cells;
    const [ex, ey] = [cx / cells - mx * mean, cy / cells - my * mean];
    const across = scale > 1e-6 ? (ex * vy - ey * vxy) / scale : 0;
    const down = scale > 1e-6 ? (ey * vx - ex * vxy) / scale : 0;
    return [mean - across * mx - down * my, across / STEP, down / STEP];
  });
}

export const shadeAt = ([start, across, down]: PanelColor[number], x: number, y: number) =>
  start + across * x + down * y;

/** The surfaces a picture is made of: for every cell the first cell of its surface. */
function surfaces({ data, width }: Pixels, columns: number, rows: number) {
  const parent = new Int32Array(columns * rows);
  for (let at = 0; at < parent.length; at += 1) parent[at] = at;
  const rootOf = (at: number) => {
    while (parent[at] !== at) at = parent[at] = parent[parent[at]];
    return at;
  };
  const pixel = (cell: number) =>
    (((cell / columns) | 0) * STEP * width + (cell % columns) * STEP) * 4;
  const alike = (a: number, b: number) => {
    const [one, two] = [pixel(a), pixel(b)];
    return (
      Math.abs(data[one] - data[two]) < SMOOTH &&
      Math.abs(data[one + 1] - data[two + 1]) < SMOOTH &&
      Math.abs(data[one + 2] - data[two + 2]) < SMOOTH
    );
  };
  // Edges are left out: along a soft, leaning edge one surface would run over into the next.
  const edge = new Uint8Array(parent.length);
  for (let at = 0; at < parent.length; at += 1) {
    if (at % columns > 0 && !alike(at, at - 1)) edge[at] = edge[at - 1] = 1;
    if (at >= columns && !alike(at, at - columns)) edge[at] = edge[at - columns] = 1;
  }
  for (let at = 0; at < parent.length; at += 1) {
    if (edge[at]) continue;
    if (at % columns > 0 && !edge[at - 1]) parent[rootOf(at)] = rootOf(at - 1);
    if (at >= columns && !edge[at - columns]) parent[rootOf(at)] = rootOf(at - columns);
  }
  const all = new Map<number, Surface>();
  for (let at = 0; at < parent.length; at += 1) {
    const id = (parent[at] = rootOf(at));
    const [x, y] = [at % columns, (at / columns) | 0];
    let surface = all.get(id);
    if (!surface) {
      surface = {
        id,
        cells: 0,
        left: x,
        top: y,
        right: x,
        bottom: y,
        sums: new Float64Array(14),
        color: [],
        spread: 0,
      };
      all.set(id, surface);
    }
    surface.cells += 1;
    surface.left = Math.min(surface.left, x);
    surface.right = Math.max(surface.right, x);
    surface.bottom = y;
    const { sums } = surface;
    sums[0] += x;
    sums[1] += y;
    sums[2] += x * x;
    sums[3] += y * y;
    sums[4] += x * y;
    for (let channel = 0; channel < 3; channel += 1) {
      const shade = data[pixel(at) + channel];
      sums[5 + channel * 3] += shade;
      sums[6 + channel * 3] += shade * x;
      sums[7 + channel * 3] += shade * y;
    }
  }
  const large = new Map(
    [...all].filter(
      ([, { left, right, top, bottom }]) =>
        (right - left + 1) * STEP >= SMALLEST.width && (bottom - top + 1) * STEP >= SMALLEST.height,
    ),
  );
  for (const surface of large.values()) {
    surface.color = fitted(surface.cells, surface.sums);
  }
  for (let at = 0; at < parent.length; at += 1) {
    const surface = large.get(parent[at]);
    if (!surface) continue;
    const from = pixel(at);
    const [x, y] = [(at % columns) * STEP, ((at / columns) | 0) * STEP];
    const [red, green, blue] = surface.color;
    if (
      Math.abs(data[from] - shadeAt(red, x, y)) > PLAIN ||
      Math.abs(data[from + 1] - shadeAt(green, x, y)) > PLAIN ||
      Math.abs(data[from + 2] - shadeAt(blue, x, y)) > PLAIN
    ) {
      surface.spread += 1;
    }
  }
  return { parent, large: [...large.values()] };
}

interface Region {
  cells: number[];
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Everything of a surface's colour that hangs together with it. Letters that touch the side of a
 * button part it into several surfaces, which this puts together again. `marks` gets `mark` at
 * every cell of it.
 */
function regionOf(
  { data, width }: Pixels,
  { left, top, right, bottom, id, color }: Surface,
  parent: Int32Array,
  columns: number,
  marks: Int32Array,
  mark: number,
): Region {
  const region: Region = { cells: [], left, top, right, bottom };
  const { cells } = region;
  for (let y = top; y <= bottom; y += 1) {
    for (let x = left; x <= right; x += 1) {
      const at = y * columns + x;
      if (parent[at] !== id) continue;
      marks[at] = mark;
      cells.push(at);
    }
  }
  const visit = (at: number) => {
    if (marks[at] === mark) return;
    const [x, y] = [at % columns, (at / columns) | 0];
    const from = (y * STEP * width + x * STEP) * 4;
    for (let channel = 0; channel < 3; channel += 1) {
      const shade = shadeAt(color[channel], x * STEP, y * STEP);
      if (Math.abs(data[from + channel] - shade) > PLAIN * 2) return;
    }
    marks[at] = mark;
    cells.push(at);
    region.left = Math.min(region.left, x);
    region.right = Math.max(region.right, x);
    region.top = Math.min(region.top, y);
    region.bottom = Math.max(region.bottom, y);
  };
  for (let next = 0; next < cells.length; next += 1) {
    const at = cells[next];
    if (at % columns > 0) visit(at - 1);
    if (at % columns < columns - 1) visit(at + 1);
    if (at >= columns) visit(at - columns);
    if (at + columns < marks.length) visit(at + columns);
  }
  return region;
}

/** Every place of a picture is looked at so many times at most, for one surface after the other. */
const MOST_LOOKS = 24;

/** Letters cut off at the picture's side are at most this large, in cells, and leave room open. */
const CUT_OFF = { side: 110, filled: 0.6 };

/**
 * The cells a region goes around: letters on a button. Places open to its side, such as round
 * corners, do not count; letters that touch the side of the whole picture do.
 */
function insideOf(
  region: Region,
  marks: Int32Array,
  mark: number,
  columns: number,
  rows: number,
): number[] {
  const { left, top, right, bottom } = region;
  const [wide, high] = [right - left + 1, bottom - top + 1];
  // What can be reached from the sides is outside.
  const outside = new Uint8Array(wide * high);
  let found: number[] = [];
  const visit = (x: number, y: number) => {
    const at = y * wide + x;
    if (outside[at] || marks[(top + y) * columns + left + x] === mark) return;
    outside[at] = 1;
    found.push(at);
  };
  const spread = () => {
    for (let next = 0; next < found.length; next += 1) {
      const [x, y] = [found[next] % wide, (found[next] / wide) | 0];
      if (x > 0) visit(x - 1, y);
      if (x < wide - 1) visit(x + 1, y);
      if (y > 0) visit(x, y - 1);
      if (y < high - 1) visit(x, y + 1);
    }
  };
  const sides = [
    { isCut: top === 0, length: wide, at: (along: number) => [along, 0] },
    { isCut: bottom === rows - 1, length: wide, at: (along: number) => [along, high - 1] },
    { isCut: left === 0, length: high, at: (along: number) => [0, along] },
    { isCut: right === columns - 1, length: high, at: (along: number) => [wide - 1, along] },
  ];
  for (const { isCut, length, at } of sides) {
    if (isCut) continue;
    for (let along = 0; along < length; along += 1) visit(at(along)[0], at(along)[1]);
  }
  spread();
  const inside: number[] = [];
  for (const { isCut, length, at } of sides) {
    if (!isCut) continue;
    for (let along = 0; along < length; along += 1) {
      found = [];
      visit(at(along)[0], at(along)[1]);
      if (found.length === 0) continue;
      spread();
      const box = { left: wide, right: 0, top: high, bottom: 0 };
      for (const cell of found) {
        const [x, y] = [cell % wide, (cell / wide) | 0];
        box.left = Math.min(box.left, x);
        box.right = Math.max(box.right, x);
        box.top = Math.min(box.top, y);
        box.bottom = Math.max(box.bottom, y);
      }
      const isSmall = Math.min(box.right - box.left, box.bottom - box.top) < CUT_OFF.side;
      if (!isSmall || found.length > areaOf(box) * CUT_OFF.filled) continue;
      for (const cell of found) {
        inside.push((top + ((cell / wide) | 0)) * columns + left + (cell % wide));
      }
    }
  }
  for (let y = 0; y < high; y += 1) {
    for (let x = 0; x < wide; x += 1) {
      const at = (top + y) * columns + left + x;
      if (!outside[y * wide + x] && marks[at] !== mark) inside.push(at);
    }
  }
  return inside;
}

/** A part of what a region goes around this large, in both ways, is a surface, not letters. */
const SURFACE = { share: 0.15, side: 0.2 };

/**
 * What a region goes around, split into letters and parts as large as surfaces of their own: a
 * sheet of paper lying on a desk is not letters on the desk.
 */
function lettersOf(inside: number[], region: Region, columns: number) {
  const { left, top, right, bottom } = region;
  const [wide, high] = [right - left + 1, bottom - top + 1];
  const area = wide * high;
  const isInside = new Set(inside);
  const seen = new Set<number>();
  const kept: number[] = [];
  const surfaces: number[][] = [];
  for (const start of inside) {
    if (seen.has(start)) continue;
    const part = [start];
    seen.add(start);
    const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
    for (let next = 0; next < part.length; next += 1) {
      const at = part[next];
      const [x, y] = [at % columns, (at / columns) | 0];
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x);
      box.top = Math.min(box.top, y);
      box.bottom = Math.max(box.bottom, y);
      for (const near of [x > 0 ? at - 1 : -1, at + 1, at - columns, at + columns]) {
        if (near < 0 || seen.has(near) || !isInside.has(near)) continue;
        if (near === at + 1 && x === columns - 1) continue;
        seen.add(near);
        part.push(near);
      }
    }
    const isSurface =
      part.length > area * SURFACE.share &&
      box.right - box.left + 1 > wide * SURFACE.side &&
      box.bottom - box.top + 1 > high * SURFACE.side;
    if (isSurface) surfaces.push(part);
    else kept.push(...part);
  }
  return { kept, surfaces };
}

/** Whether a region reaches along all four sides of its box, as no letter does. */
function hasSides(
  { left, top, right, bottom }: Region,
  marks: Int32Array,
  mark: number,
  columns: number,
) {
  const share = (length: number, cell: (along: number) => number) => {
    let own = 0;
    for (let along = 0; along < length; along += 1) if (marks[cell(along)] === mark) own += 1;
    return own / length;
  };
  const row = (y: number) => share(right - left + 1, (along) => y * columns + left + along);
  const column = (x: number) => share(bottom - top + 1, (along) => (top + along) * columns + x);
  return Math.min(row(top + 3), row(bottom - 3), column(left + 3), column(right - 3)) > 0.75;
}

const areaOf = ({ left, right, top, bottom }: Omit<Region, "cells">) =>
  (right - left + 1) * (bottom - top + 1);

/** Find the panels of a picture. Large letters are surfaces too, but nothing stands on them. */
export function panelsOf(pixels: Pixels): Panels {
  const columns = Math.ceil(pixels.width / STEP);
  const rows = Math.ceil(pixels.height / STEP);
  const { parent, large } = surfaces(pixels, columns, rows);
  const of = new Int32Array(columns * rows).fill(-1);
  const marks = new Int32Array(columns * rows);
  const found: Array<{
    cells: number[];
    surfaces: number[][];
    area: number;
    color: PanelColor;
    box: Piece;
  }> = [];
  const taken = new Set<number>();
  large.sort((a, b) => areaOf(b) - areaOf(a));
  let looked = 0;
  large.forEach((surface, index) => {
    // In the grain of a photo every surface runs over most of the picture.
    if (looked > marks.length * MOST_LOOKS) return;
    if (taken.has(surface.id) || surface.spread > surface.cells * 0.1) return;
    const mark = index + 1;
    const region = regionOf(pixels, surface, parent, columns, marks, mark);
    looked += region.cells.length + areaOf(region);
    const around = insideOf(region, marks, mark, columns, rows);
    const area = areaOf(region);
    // A word whose letters hang together, as in Bangla, leaves much of its box open.
    if (around.length < 6 || (region.cells.length + around.length) / area < SOLID) return;
    const { kept: inside, surfaces } = lettersOf(around, region, columns);
    const wide = region.right - region.left > (region.bottom - region.top) * 1.8;
    // An "O" or a "B" goes around something as well.
    if (!(region.cells.length > area * 0.85 || wide || hasSides(region, marks, mark, columns))) {
      return;
    }
    for (const cell of region.cells) taken.add(parent[cell]);
    const box = {
      x0: region.left * STEP,
      y0: region.top * STEP,
      x1: Math.min(pixels.width, (region.right + 1) * STEP),
      y1: Math.min(pixels.height, (region.bottom + 1) * STEP),
    };
    found.push({ cells: region.cells.concat(inside), surfaces, area, color: surface.color, box });
  });
  // Smaller ones lie on larger ones, also when a small part of the larger one was found last.
  found.sort((a, b) => b.area - a.area);
  found.forEach(({ cells }, number) => {
    for (const cell of cells) of[cell] = number;
  });
  // A surface inside a panel that is a panel of its own stays on it, as letters do; one that is
  // not, such as paper on a desk whose shading is uneven, is measured against what is around it.
  found.forEach(({ surfaces }, number) => {
    for (const part of surfaces) {
      const covered = part.filter((cell) => of[cell] >= 0).length;
      if (covered < part.length * 0.5) continue;
      for (const cell of part) if (of[cell] < 0) of[cell] = number;
    }
  });
  return {
    columns,
    rows,
    of,
    colors: found.map(({ color }) => color),
    boxes: found.map(({ box }) => box),
  };
}
