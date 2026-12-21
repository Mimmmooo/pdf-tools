import type { Box } from "../annotations";
import type { Pixels } from "../pageColors";
import { frameOf } from "./frames";
import type { OcrLine } from "./ocrLines";
import { heightOf, piecesOf, spotsOf, widthOf } from "./pieces";
import type { Piece, Spot } from "./pieces";

/**
 * Text that does not run from left to right: the name beside a chart, a book's spine, narrow
 * table headers, a page scanned sideways or upside down. The recognition engines read level text
 * only, so such text is found here, turned level to be read, and its lines are put back.
 */

/** The way text runs, in degrees counterclockwise: 90 is up, 270 is down, 180 is upside down. */
export type Turn = 90 | 180 | 270;

interface Size {
  width: number;
  height: number;
}

/** A place on a picture of this size, on the picture turned so that text running `turn` is level. */
export function turnPiece({ x0, y0, x1, y1 }: Piece, turn: Turn, { width, height }: Size): Piece {
  if (turn === 90) return { x0: height - y1, y0: x0, x1: height - y0, y1: x1 };
  if (turn === 270) return { x0: y0, y0: width - x1, x1: y1, y1: width - x0 };
  return { x0: width - x1, y0: height - y1, x1: width - x0, y1: height - y0 };
}

/** The picture turned so that text running `turn` is level. */
export function turnPicture({ data, width, height }: Pixels, turn: Turn) {
  const bytes = data instanceof Uint8ClampedArray ? data : new Uint8ClampedArray(data);
  const from = new Uint32Array(bytes.buffer, bytes.byteOffset, width * height);
  const out = new Uint32Array(width * height);
  const wide = turn === 180 ? width : height;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const to =
        turn === 90
          ? x * wide + height - 1 - y
          : turn === 270
            ? (width - 1 - x) * wide + y
            : (height - 1 - y) * wide + width - 1 - x;
      out[to] = from[y * width + x];
    }
  }
  return {
    data: new Uint8ClampedArray(out.buffer),
    width: wide,
    height: turn === 180 ? height : width,
  };
}

/** Lines read from a picture turned by `turn`, in their places on the page of this size. */
export function turnBack(lines: OcrLine[], turn: Turn, { width, height }: Size): OcrLine[] {
  const back = ([x1, y1, x2, y2]: Box): Box =>
    turn === 90
      ? [width - y2, x1, width - y1, x2]
      : turn === 270
        ? [y1, height - x2, y2, height - x1]
        : [width - x2, height - y2, width - x1, height - y1];
  return lines.map((line) => {
    const box = back(line.box);
    return {
      ...line,
      angle: turn,
      box,
      x: box[0],
      baseline: box[1],
      words: line.words.map((word) => ({ ...word, box: back(word.box) })),
    };
  });
}

/**
 * The lines of a page as if most of them were level, with the size the page has then: a page
 * scanned sideways or leaning becomes one that can be written into a document. Lines that run
 * another way are in `others`, as they are on the page.
 */
export function levelled(
  lines: OcrLine[],
  size: Size,
): { angle: number; lines: OcrLine[]; others: OcrLine[]; size: Size } {
  const letters = new Map<number, number>();
  for (const { angle = 0, text } of lines) {
    letters.set(angle, (letters.get(angle) ?? 0) + text.length);
  }
  const angle = [...letters].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  const [main, others] = [true, false].map((own) =>
    lines.filter((line) => ((line.angle ?? 0) === angle) === own),
  );
  if (angle === 0) return { angle, lines: main, others, size };
  const isOnSide = Math.abs(Math.sin((angle * Math.PI) / 180)) > Math.SQRT1_2;
  const level = isOnSide ? { width: size.height, height: size.width } : size;
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  const turned = main.map((line): OcrLine => {
    const frame = frameOf(line);
    const [dx, dy] = [frame.x - size.width / 2, frame.y - size.height / 2];
    const x = level.width / 2 + dx * cos + dy * sin;
    const y = level.height / 2 - dx * sin + dy * cos;
    const words = line.words.map((word, at) => {
      const [from, to] = frame.spans[at];
      return { ...word, box: [x + from, y, x + to, y + frame.size] as Box };
    });
    const [first, last] = [words[0].box[0], words[words.length - 1].box[2]];
    return {
      ...line,
      angle: undefined,
      frame: undefined,
      words,
      box: [first, y, last, y + frame.size],
      x: first,
      width: last - first,
      baseline: y,
    };
  });
  return { angle, lines: turned, others, size: level };
}

/** More spots than this are the grain of a photo; looking at each would take too long. */
const MOST_SPOTS = 12_000;
/** Letters are nearer to the next letter than to the next line, at least by this much. */
const NEARER = 0.75;
/** A line of text is at least this many times longer than it is thick. */
const LONG = 1.5;

/** Letter-sized spots that have their nearest neighbour above or below, not beside them. */
function sidewaysSpots(spots: Spot[], usual: number): Set<Spot> {
  const cell = usual * 3;
  const grid = new Map<string, Spot[]>();
  const cellsOf = ({ x0, y0, x1, y1 }: Piece, reach: number) => {
    const keys: string[] = [];
    for (let row = Math.floor((y0 - reach) / cell); row <= (y1 + reach) / cell; row += 1) {
      for (let column = Math.floor((x0 - reach) / cell); column <= (x1 + reach) / cell; column += 1)
        keys.push(`${column}:${row}`);
    }
    return keys;
  };
  for (const spot of spots) {
    for (const key of cellsOf(spot, 0)) {
      const there = grid.get(key);
      if (there) there.push(spot);
      else grid.set(key, [spot]);
    }
  }
  const sideways = new Set<Spot>();
  const level = new Set<Spot>();
  const above = new Map<Spot, Spot[]>();
  for (const spot of spots) {
    let beside = Infinity;
    let along = Infinity;
    const column: Spot[] = [];
    for (const other of new Set(cellsOf(spot, usual * 1.5).flatMap((key) => grid.get(key) ?? []))) {
      // Dots inside a letter are parts of it.
      if (other === spot || isInside(other, spot) || isInside(spot, other)) continue;
      const across = Math.max(other.x0 - spot.x1, spot.x0 - other.x1);
      const down = Math.max(other.y0 - spot.y1, spot.y0 - other.y1);
      const low = Math.min(heightOf(spot), heightOf(other));
      const narrow = Math.min(widthOf(spot), widthOf(other));
      if (-down > low * 0.5) beside = Math.min(beside, Math.max(0, across));
      if (-across > narrow * 0.5) {
        along = Math.min(along, Math.max(0, down));
        if (down < usual) column.push(other);
      }
    }
    above.set(spot, column);
    if (along < usual * 1.5 && along < beside * NEARER) sideways.add(spot);
    else if (beside < usual * 1.5) level.add(spot);
    // A Bangla word hangs together, so a long upright spot is a word that runs sideways.
    else if (heightOf(spot) > widthOf(spot) * 2 && widthOf(spot) > usual * 0.5) sideways.add(spot);
  }
  // Between two lines that run sideways, a letter may be nearer to the other line.
  for (const spot of level) {
    const column = above.get(spot)!;
    if (column.length >= 2 && column.every((other) => sideways.has(other))) sideways.add(spot);
  }
  return sideways;
}

/**
 * Pieces of an evened-out picture that may be text running up or down, from the way its letters
 * stand to each other. Only reading them tells whether they are.
 */
export function sidewaysPieces(pixels: Pixels, all: Spot[] = spotsOf(pixels)): Piece[] {
  const large = all.filter((spot) => spot.ink >= 4 && Math.max(heightOf(spot), widthOf(spot)) >= 8);
  if (large.length < 3 || large.length > MOST_SPOTS) return [];
  const thick = large
    .map((spot) => Math.min(heightOf(spot), widthOf(spot)))
    .filter((size) => size >= 8 && size <= 160)
    .sort((a, b) => a - b);
  if (thick.length === 0) return [];
  const usual = thick[thick.length >> 1];
  const letters = large.filter((spot) => {
    const [short, long] = [heightOf(spot), widthOf(spot)].sort((a, b) => a - b);
    return long >= usual * 0.6 && short < usual * 6 && !(long > usual * 6 && short < usual * 0.4);
  });
  const sideways = sidewaysSpots(letters, usual);
  if (sideways.size === 0) return [];
  const level = new Set(letters.filter((spot) => !sideways.has(spot)));
  const turned = turnPicture(pixels, 90);
  const spots = all
    .filter((spot) => !level.has(spot))
    .map((spot) => ({ ...turnPiece(spot, 90, pixels), ink: spot.ink }));
  const own = [...sideways].map((spot) => turnPiece(spot, 90, pixels));
  const size = { width: turned.width, height: turned.height };
  return piecesOf(turned, spots)
    .filter((piece) => {
      if (widthOf(piece) < heightOf(piece) * LONG) return false;
      const inside = own.filter((spot) => isInside(spot, piece));
      // Bangla words hang together, so a line of them has few spots.
      return inside.length >= 3 || inside.some((spot) => widthOf(spot) > heightOf(spot) * 2);
    })
    .map((piece) => turnPiece(piece, 270, size));
}

/** Whether the middle of a place lies in another. */
export const isInside = (one: Piece, other: Piece) => {
  const [x, y] = [(one.x0 + one.x1) / 2, (one.y0 + one.y1) / 2];
  return x > other.x0 && x < other.x1 && y > other.y0 && y < other.y1;
};

/** Room around a piece that goes with it, in pixels: the soft edges of its letters. */
const EDGE = 3;

/** The picture with only what is in some places, or with all but that; the rest is white. */
export function partOf({ data, width, height }: Pixels, places: Piece[], keep: boolean) {
  const out = keep
    ? new Uint8ClampedArray(data.length).fill(255)
    : new Uint8ClampedArray(data as Uint8ClampedArray);
  for (const { x0, y0, x1, y1 } of places) {
    const left = Math.max(0, x0 - EDGE) * 4;
    const right = Math.min(width, x1 + EDGE) * 4;
    for (let y = Math.max(0, y0 - EDGE); y < Math.min(height, y1 + EDGE); y += 1) {
      const row = y * width * 4;
      if (keep) for (let at = row + left; at < row + right; at += 1) out[at] = data[at];
      else out.fill(255, row + left, row + right);
    }
  }
  return { data: out, width, height };
}
