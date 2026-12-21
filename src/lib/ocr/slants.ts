import { leanOf } from "./deskew";
import { heightOf, spotsOf, widthOf } from "./pieces";
import type { Piece, Spot } from "./pieces";
import type { Picture } from "./prepare";

/**
 * Text at a slant: the names below a chart's bars, a stamp, a watermark. Its letters hang
 * together in a row that is neither level nor upright. Each row is cut out and turned level here;
 * reading it tells whether it is text.
 */
export interface Slanted {
  /** The row turned level: dark letters on white. */
  picture: Picture;
  /** The same letters as they stand on the page, to see whether they read well that way. */
  asItIs: Picture;
  /** The middle of the row on the page, in pixels from the top left. */
  x: number;
  y: number;
  /** The way it runs, in degrees counterclockwise, from -90 to 90. */
  degrees: number;
  /** Its letters on the page. */
  spots: Piece[];
}

/** More spots than this are the grain of a photo. */
const MOST_SPOTS = 6000;
/** Larger spots, in pixels, say nothing about the size of the letters. */
const LARGEST = 420;
/** A single spot this large may be a whole word. */
const WORD = 60;
/** Rows of a picture that are looked at. */
const MOST_ROWS = 40;
/** Leaning less than this from level or upright, text is read well as it is. */
const LEAST = 8;

const sideOf = (spot: Piece) => Math.max(heightOf(spot), widthOf(spot));
const middleOf = ({ x0, y0, x1, y1 }: Piece) => [(x0 + x1) / 2, (y0 + y1) / 2];

/** The room between two places, along the side where it is larger. */
const apartOf = (one: Piece, other: Piece) =>
  Math.max(one.x0 - other.x1, other.x0 - one.x1, one.y0 - other.y1, other.y0 - one.y1);

/** Letters of about one size that are as near to each other as those of a word. */
function rowsOf(letters: Spot[], usual: number, isWatermark: boolean): Spot[][] {
  const reach = 1.35;
  const cell = usual * 4;
  const grid = new Map<string, number[]>();
  letters.forEach((spot, index) => {
    const [x, y] = middleOf(spot);
    const key = `${Math.floor(x / cell)}:${Math.floor(y / cell)}`;
    grid.set(key, [...(grid.get(key) ?? []), index]);
  });
  const parent = letters.map((_, index) => index);
  const rootOf = (at: number): number => {
    while (parent[at] !== at) at = parent[at] = parent[parent[at]];
    return at;
  };
  letters.forEach((spot, index) => {
    const [x, y] = middleOf(spot);
    const far = Math.ceil((sideOf(spot) * reach * 1.6) / cell);
    for (let row = -far; row <= far; row += 1) {
      for (let column = -far; column <= far; column += 1) {
        const key = `${Math.floor(x / cell) + column}:${Math.floor(y / cell) + row}`;
        for (const other of grid.get(key) ?? []) {
          if (other <= index) continue;
          const [own, its] = [sideOf(spot), sideOf(letters[other])];
          if (Math.max(own, its) > Math.min(own, its) * (isWatermark ? 5 : 2.4)) {
            // The last letter of a Bangla word may stand alone beside all others.
            const apart = apartOf(spot, letters[other]);
            const isBeside = apart < Math.min(own, its) * 0.3 && Math.max(own, its) >= WORD;
            if (isBeside && Math.max(own, its) < Math.min(own, its) * 6) {
              parent[rootOf(other)] = rootOf(index);
            }
            continue;
          }
          const [ox, oy] = middleOf(letters[other]);
          if (Math.hypot(ox - x, oy - y) < ((own + its) / 2) * reach) {
            parent[rootOf(other)] = rootOf(index);
          }
        }
      }
    }
  });
  const rows = new Map<number, Spot[]>();
  letters.forEach((spot, index) => {
    const root = rootOf(index);
    rows.set(root, [...(rows.get(root) ?? []), spot]);
  });
  return [...rows.values()];
}

/** The way the ink of some letters stretches, in degrees, and how much longer than wide it is. */
function stretchOf({ data, width }: Picture, spots: Piece[]) {
  let [n, sx, sy, sxx, syy, sxy] = [0, 0, 0, 0, 0, 0];
  for (const { x0, y0, x1, y1 } of spots) {
    const step = Math.max(1, Math.floor(Math.min(x1 - x0, y1 - y0) / 24));
    for (let y = y0; y < y1; y += step) {
      for (let x = x0; x < x1; x += step) {
        const ink = (255 - data[(y * width + x) * 4]) * step * step;
        if (ink < 100) continue;
        n += ink;
        sx += ink * x;
        sy += ink * y;
        sxx += ink * x * x;
        syy += ink * y * y;
        sxy += ink * x * y;
      }
    }
  }
  if (n === 0) return { degrees: 0, long: 0 };
  const [mx, my] = [sx / n, sy / n];
  const [vx, vy, vxy] = [sxx / n - mx * mx, syy / n - my * my, sxy / n - mx * my];
  const spread = Math.hypot((vx - vy) / 2, vxy);
  const [most, least] = [(vx + vy) / 2 + spread, Math.max(1e-6, (vx + vy) / 2 - spread)];
  // Rows of pixels go down, angles go up.
  return { degrees: (-Math.atan2(2 * vxy, vx - vy) * 90) / Math.PI, long: Math.sqrt(most / least) };
}

/** Only some letters of a picture, with room around them. */
function cutSpots({ data, width, height }: Picture, spots: Piece[], room: number) {
  const x0 = Math.max(0, Math.min(...spots.map((spot) => spot.x0)) - room);
  const y0 = Math.max(0, Math.min(...spots.map((spot) => spot.y0)) - room);
  const x1 = Math.min(width, Math.max(...spots.map((spot) => spot.x1)) + room);
  const y1 = Math.min(height, Math.max(...spots.map((spot) => spot.y1)) + room);
  const out = new Uint8ClampedArray((x1 - x0) * (y1 - y0) * 4).fill(255);
  for (const spot of spots) {
    for (let y = Math.max(y0, spot.y0 - 2); y < Math.min(y1, spot.y1 + 2); y += 1) {
      const from = (y * width + Math.max(x0, spot.x0 - 2)) * 4;
      const to = (y * width + Math.min(x1, spot.x1 + 2)) * 4;
      const at = ((y - y0) * (x1 - x0) + Math.max(x0, spot.x0 - 2) - x0) * 4;
      out.set(data.subarray(from, to), at);
    }
  }
  return { picture: { data: out, width: x1 - x0, height: y1 - y0 }, x0, y0 };
}

/** A picture turned so that what runs `degrees` is level, large enough to hold all of it. */
export function levelOut({ data, width, height }: Picture, degrees: number): Picture {
  const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  const wide = Math.ceil(width * Math.abs(cos) + height * Math.abs(sin));
  const high = Math.ceil(width * Math.abs(sin) + height * Math.abs(cos));
  const out = new Uint8ClampedArray(wide * high * 4).fill(255);
  for (let y = 0; y < high; y += 1) {
    for (let x = 0; x < wide; x += 1) {
      const [dx, dy] = [x + 0.5 - wide / 2, y + 0.5 - high / 2];
      const fromX = dx * cos + dy * sin + width / 2 - 0.5;
      const fromY = -dx * sin + dy * cos + height / 2 - 0.5;
      if (fromX < 0 || fromY < 0 || fromX >= width - 1 || fromY >= height - 1) continue;
      const [left, top] = [Math.floor(fromX), Math.floor(fromY)];
      const [u, v] = [fromX - left, fromY - top];
      const at = (top * width + left) * 4;
      const below = at + width * 4;
      const shade =
        (data[at] * (1 - u) + data[at + 4] * u) * (1 - v) +
        (data[below] * (1 - u) + data[below + 4] * u) * v;
      const to = (y * wide + x) * 4;
      out[to] = out[to + 1] = out[to + 2] = shade;
    }
  }
  return { data: out, width: wide, height: high };
}

const isSlanted = (degrees: number, least: number) =>
  Math.abs(degrees) >= least && Math.abs(degrees) <= 90 - least;

/**
 * Rows of letters of an evened-out picture that may be text at a slant, the longest first. The
 * letters of a watermark may run together, and it may be level too.
 */
export function slantedRows(
  pixels: Picture,
  all: Spot[] = spotsOf(pixels),
  isWatermark = false,
): Slanted[] {
  const [least, atLeast] = isWatermark ? [60, 0] : [8, LEAST];
  // Bars, boxes and the lines of drawings are full or nearly empty.
  const large = all.filter((spot) => {
    const filled = spot.ink / (heightOf(spot) * widthOf(spot));
    return spot.ink >= 12 && sideOf(spot) >= least && filled > 0.06 && filled < 0.93;
  });
  if (large.length === 0 || large.length > MOST_SPOTS) return [];
  // Not the size of the many small parts of joined letters: larger spots count for more.
  const sides = large
    .filter((spot) => sideOf(spot) <= LARGEST)
    .sort((a, b) => sideOf(a) - sideOf(b));
  const half = sides.reduce((sum, spot) => sum + sideOf(spot), 0) / 2;
  let seen = 0;
  const usual = sideOf(sides.find((spot) => (seen += sideOf(spot)) >= half) ?? large[0]);
  const letters = large.filter(
    (spot) => sideOf(spot) >= usual * 0.45 && sideOf(spot) < pixels.width * 0.6,
  );
  const found: Slanted[] = [];
  const rows = rowsOf(letters, isWatermark ? Math.max(...letters.map(sideOf)) : usual, isWatermark)
    // Bangla letters hang together, so a word is one spot.
    .filter((row) => row.length >= 3 || row.some((spot) => sideOf(spot) >= WORD))
    .sort((a, b) => b.length - a.length);
  for (const row of rows) {
    if (found.length >= MOST_ROWS) break;
    const { degrees, long } = stretchOf(pixels, row);
    if (!isSlanted(degrees, atLeast) || long < 1.7) continue;
    // Points, dots and accents are left out of the row, but belong to it.
    const near = all.filter(
      (mark) =>
        !row.includes(mark) &&
        sideOf(mark) < usual * 0.45 &&
        row.some((spot) => {
          const [x, y] = middleOf(mark);
          const reach = sideOf(spot) * 0.3;
          return (
            x > spot.x0 - reach && x < spot.x1 + reach && y > spot.y0 - reach && y < spot.y1 + reach
          );
        }),
    );
    const spots = [...row, ...near];
    const { picture: asItIs, x0, y0 } = cutSpots(pixels, spots, 8);
    // The first and last letters pull the stretch to their side; level rows tell the angle well.
    const rough = levelOut(asItIs, degrees);
    const exact = degrees - leanOf(rough);
    if (!isSlanted(exact, atLeast)) continue;
    found.push({
      picture: exact === degrees ? rough : levelOut(asItIs, exact),
      asItIs,
      x: x0 + asItIs.width / 2,
      y: y0 + asItIs.height / 2,
      degrees: exact,
      spots,
    });
  }
  return found;
}
