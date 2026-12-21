import type { Pixels } from "../pageColors";
import type { RecognizedBlock } from "./ocrLines";

/** A piece of text on one line of an evened-out picture, in pixels from its top left. */
export interface Piece {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Darker than this is ink. */
const INK = 150;

/** A gap of this many letter heights starts another piece; typewriter letters stand far apart. */
const WIDE_GAP = 1.5;

export const heightOf = ({ y0, y1 }: Piece) => y1 - y0;
export const widthOf = ({ x0, x1 }: Piece) => x1 - x0;

/** A connected spot of ink with the number of its pixels. */
export interface Spot extends Piece {
  ink: number;
}

/** Every connected spot of ink. */
export function spotsOf({ data, width, height }: Pixels): Spot[] {
  const label = new Int32Array(width * height);
  const parent = [0];
  const rootOf = (id: number) => {
    while (parent[id] !== id) id = parent[id] = parent[parent[id]];
    return id;
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = y * width + x;
      if (data[at * 4] >= INK) continue;
      const near = [
        x > 0 ? label[at - 1] : 0,
        y > 0 && x > 0 ? label[at - width - 1] : 0,
        y > 0 ? label[at - width] : 0,
        y > 0 && x < width - 1 ? label[at - width + 1] : 0,
      ];
      let id = 0;
      for (const other of near) {
        if (other === 0) continue;
        const root = rootOf(other);
        if (id === 0) id = root;
        else if (root !== id) parent[root] = id;
      }
      if (id === 0) id = parent.push(parent.length) - 1;
      label[at] = id;
    }
  }
  const spots = new Map<number, Spot>();
  for (let at = 0; at < label.length; at += 1) {
    if (label[at] === 0) continue;
    const id = rootOf(label[at]);
    const [x, y] = [at % width, (at / width) | 0];
    const spot = spots.get(id);
    if (!spot) spots.set(id, { x0: x, y0: y, x1: x + 1, y1: y + 1, ink: 1 });
    else {
      spot.x0 = Math.min(spot.x0, x);
      spot.x1 = Math.max(spot.x1, x + 1);
      spot.y1 = y + 1;
      spot.ink += 1;
    }
  }
  return [...spots.values()];
}

/** Letters taller than this, in pixels, are only looked for after all others. */
const TALL = 160;
/** More large spots than this are a drawing or a photo, not a heading. */
const MOST_LARGE = 60;

/** Whether an upright line stands between two places: the side of a table cell. */
function hasRule(pixels: Pixels, x0: number, x1: number, y0: number, y1: number) {
  const { data, width, height } = pixels;
  // Longer than letters are, or an "l" would be one.
  const more = Math.round((y1 - y0) * 0.35);
  y0 = Math.max(0, y0 - more);
  y1 = Math.min(height, y1 + more);
  for (let x = x0; x < x1; x += 1) {
    let y = y0;
    while (y < y1 && data[(y * width + x) * 4] < 200) y += 1;
    if (y >= y1) return true;
  }
  return false;
}

/**
 * Pieces of text: letters side by side, without the lines of tables, the bars of charts and
 * pictures around them. A wide gap starts another piece.
 */
export function piecesOf(pixels: Pixels, all: Spot[] = spotsOf(pixels), tallest = TALL): Piece[] {
  const spots = all.filter((spot) => spot.ink >= 4);
  const heights = spots
    .filter(
      (spot) => heightOf(spot) >= 10 && heightOf(spot) <= tallest && widthOf(spot) < tallest * 1.5,
    )
    .map(heightOf)
    .sort((a, b) => a - b);
  // Nothing but very large letters: a banner, a watermark.
  if (heights.length === 0) return tallest === TALL ? piecesOf(pixels, all, 700) : [];
  const usual = heights[heights.length >> 1];
  const letters = spots.filter((spot) => {
    const [high, wide] = [heightOf(spot), widthOf(spot)];
    const filled = spot.ink / (high * wide);
    if (high > usual * 5 || wide > usual * 14) return false;
    // Rules and the sides of boxes.
    if (wide > usual * 3 && (high < usual * 0.35 || filled < 0.12)) return false;
    if (high > usual * 1.8 && wide < usual * 0.2) return false;
    if (high > usual * 2 && filled < 0.12) return false;
    return !(filled > 0.9 && high > usual * 0.9 && wide > usual * 0.9);
  });
  const isMark = (spot: Piece) => heightOf(spot) < usual * 0.45;
  const tall = letters.filter((spot) => !isMark(spot));
  const marks = letters.filter(isMark);
  const pieces: Piece[] = [];
  for (const { x0, y0, x1, y1 } of tall.sort((a, b) => a.x0 - b.x0)) {
    let home: Piece | undefined;
    let least = Infinity;
    for (const piece of pieces) {
      const high = Math.max(heightOf(piece), y1 - y0);
      const shared = Math.min(y1, piece.y1) - Math.max(y0, piece.y0);
      const gap = x0 - piece.x1;
      if (shared < Math.min(heightOf(piece), y1 - y0) * 0.5 || gap > high * WIDE_GAP) continue;
      if (
        gap > 2 &&
        hasRule(pixels, piece.x1, x0, Math.max(y0, piece.y0), Math.min(y1, piece.y1))
      ) {
        continue;
      }
      if (Math.abs(gap) < least) {
        least = Math.abs(gap);
        home = piece;
      }
    }
    if (!home) pieces.push({ x0, y0, x1, y1 });
    else {
      home.x0 = Math.min(home.x0, x0);
      home.x1 = Math.max(home.x1, x1);
      home.y0 = Math.min(home.y0, y0);
      home.y1 = Math.max(home.y1, y1);
    }
  }
  // Dots, commas, dashes and accents belong to the letters they touch or stand beside.
  for (const mark of marks) {
    const reach = usual * 0.6;
    const home = pieces.find(
      (piece) =>
        mark.x1 > piece.x0 - reach &&
        mark.x0 < piece.x1 + reach &&
        mark.y0 > piece.y0 - heightOf(piece) * 0.4 &&
        mark.y1 < piece.y1 + heightOf(piece) * 0.3,
    );
    if (!home) continue;
    home.x0 = Math.min(home.x0, mark.x0);
    home.x1 = Math.max(home.x1, mark.x1);
    home.y0 = Math.min(home.y0, mark.y0);
    home.y1 = Math.max(home.y1, mark.y1);
  }
  // The large letters of a heading are too different from the rest to be found along with it.
  const large = spots.filter((spot) => {
    const filled = spot.ink / (heightOf(spot) * widthOf(spot));
    return heightOf(spot) > usual * 5 && heightOf(spot) < 700 && filled > 0.15 && filled < 0.9;
  });
  const headings =
    tallest === TALL && large.length > 1 && large.length <= MOST_LARGE
      ? piecesOf(pixels, large, 700)
      : [];
  return [...withSmallOnes(pieces), ...headings].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
}

/** Pieces with the commas and quotes beside them, which are too low or too high for their row. */
function withSmallOnes(pieces: Piece[]): Piece[] {
  const left = [...pieces].sort((a, b) => heightOf(a) - heightOf(b));
  const kept: Piece[] = [];
  while (left.length > 0) {
    const small = left.shift()!;
    const home = left.find((piece) => {
      const high = heightOf(piece);
      return (
        heightOf(small) < high * 0.6 &&
        widthOf(small) < high * 0.6 &&
        small.x0 < piece.x1 + high * 0.6 &&
        small.x1 > piece.x0 - high * 0.6 &&
        small.y0 > piece.y0 - high * 0.3 &&
        small.y1 < piece.y1 + high * 0.35
      );
    });
    if (!home) {
      kept.push(small);
      continue;
    }
    home.x0 = Math.min(home.x0, small.x0);
    home.x1 = Math.max(home.x1, small.x1);
    home.y0 = Math.min(home.y0, small.y0);
    home.y1 = Math.max(home.y1, small.y1);
  }
  return kept;
}

/** White space around every piece on a sheet, in pixels. */
const MARGIN = 30;
const BETWEEN = 24;
const AROUND = 3;

export interface Sheet {
  picture: Pixels;
  /** Where on the sheet each piece begins, with the place it was taken from. */
  rows: Array<{ top: number; bottom: number; left: number; from: Piece }>;
}

/**
 * The pieces below each other on white paper. The engine cannot tell rows and columns apart in
 * tables, charts and forms, and then leaves out words and decimal points; a list it reads well.
 */
export function sheetOf({ data, width, height }: Pixels, pieces: Piece[]): Sheet {
  let top = MARGIN;
  let wide = 0;
  const rows = pieces.map((piece) => {
    const from = {
      x0: Math.max(0, piece.x0 - AROUND),
      y0: Math.max(0, piece.y0 - AROUND),
      x1: Math.min(width, piece.x1 + AROUND),
      y1: Math.min(height, piece.y1 + AROUND),
    };
    const row = { top, bottom: top + heightOf(from), left: MARGIN, from };
    top = row.bottom + BETWEEN;
    wide = Math.max(wide, widthOf(from));
    return row;
  });
  const picture = {
    data: new Uint8ClampedArray((wide + MARGIN * 2) * (top + MARGIN) * 4).fill(255),
    width: wide + MARGIN * 2,
    height: top + MARGIN,
  };
  for (const { top: y, left, from } of rows) {
    for (let row = 0; row < heightOf(from); row += 1) {
      const start = ((from.y0 + row) * width + from.x0) * 4;
      const to = ((y + row) * picture.width + left) * 4;
      for (let at = 0; at < widthOf(from) * 4; at += 1) picture.data[to + at] = data[start + at];
    }
  }
  return { picture, rows };
}

/** Whether pieces stand side by side, as in tables, forms and charts. */
export const standSideBySide = (pieces: Piece[]) =>
  pieces.some((one) =>
    pieces.some(
      (other) =>
        other.x0 >= one.x1 &&
        Math.min(one.y1, other.y1) - Math.max(one.y0, other.y0) > heightOf(one) * 0.5,
    ),
  );

/** What was read from a sheet, at the places the pieces were taken from. */
export function onPage(blocks: RecognizedBlock[], rows: Sheet["rows"]): RecognizedBlock[] {
  return blocks.map((block) => ({
    ...block,
    paragraphs: block.paragraphs.map((paragraph) => ({
      lines: paragraph.lines.flatMap((line) => {
        const middle = (line.bbox.y0 + line.bbox.y1) / 2;
        const row = rows.find(
          ({ top, bottom }) => middle > top - BETWEEN / 2 && middle < bottom + BETWEEN / 2,
        );
        if (!row) return [];
        const { from } = row;
        const moved = (box: Piece): Piece => ({
          x0: box.x0 - row.left + from.x0,
          x1: box.x1 - row.left + from.x0,
          y0: box.y0 - row.top + from.y0,
          y1: box.y1 - row.top + from.y0,
        });
        return [
          {
            ...line,
            bbox: moved(line.bbox),
            baseline: moved(line.baseline),
            words: line.words.map((word) => ({ ...word, bbox: moved(word.bbox) })),
          },
        ];
      }),
    })),
  }));
}
