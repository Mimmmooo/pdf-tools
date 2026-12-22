import { heightOf, spotsOf, widthOf } from "./pieces";
import type { Spot } from "./pieces";
import type { Picture } from "./prepare";

/**
 * Large pale letters behind the text of a page: "DRAFT", "CONFIDENTIAL". Where lines of text cross
 * them, neither reads well, so the two are taken apart.
 */
export interface Behind {
  /** Only the pale letters, black on white, whole again where text crossed them. */
  letters: Picture;
  spots: Spot[];
  /** The page without them. */
  without: Picture;
}

/** Shades from the paper: less is its grain, and from `DARK` on it is print. */
const FAINT = 14;
const DARK = 110;
/** This much of a page is plain paper when a watermark can be told from it. */
const PLAIN = 0.5;
/**
 * The lowest letters of a watermark, in pixels: far higher than print. Pale print, such as grey
 * text in a screenshot, joins into words as wide as that, but no higher than its lines.
 */
const LARGE = 90;

/** Print covers this much of a pale letter, in pixels: a wider gap lies between two letters. */
const GAP = { across: 24, down: 56 };

/** The commonest colour of a picture, and how much of it has about that colour. */
function paperOf({ data }: Picture): { color: number[]; share: number } {
  const counts = new Map<number, number>();
  let seen = 0;
  for (let at = 0; at < data.length; at += 4 * 7) {
    const key = ((data[at] >> 3) << 10) | ((data[at + 1] >> 3) << 5) | (data[at + 2] >> 3);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    seen += 1;
  }
  let [best, most] = [0, 0];
  for (const [key, count] of counts) if (count > most) [best, most] = [key, count];
  const color = [best >> 10, (best >> 5) & 31, best & 31].map((part) =>
    Math.min(255, part * 8 + 4),
  );
  return { color: color.map((part) => (part >= 252 ? 255 : part)), share: most / seen };
}

/** Marked pixels with all that are at most `reach` from them, along rows and then columns. */
function grown(mask: Uint8Array, width: number, height: number, reach: number): Uint8Array {
  const spread = (from: Uint8Array, count: number, length: number, step: number, next: number) => {
    const out = new Uint8Array(from.length);
    for (let line = 0; line < count; line += 1) {
      let left = 0;
      for (let at = 0; at < length + reach; at += 1) {
        if (at < length && from[line * next + at * step]) left = reach * 2 + 1;
        if (left > 0 && at >= reach) out[line * next + (at - reach) * step] = 1;
        if (left > 0) left -= 1;
      }
    }
    return out;
  };
  return spread(spread(mask, height, width, 1, width), width, height, width, 1);
}

/** How far from the paper the marked pixels in the spots are, at most, leaving out the farthest. */
function palest(
  aways: Uint8Array,
  marked: Uint8Array,
  spots: Spot[],
  width: number,
  part: number,
): number {
  const counts = new Uint32Array(256);
  let total = 0;
  for (const spot of spots) {
    for (let y = spot.y0; y < spot.y1; y += 1) {
      for (let x = spot.x0; x < spot.x1; x += 1) {
        const at = y * width + x;
        if (!marked[at]) continue;
        counts[aways[at]] += 1;
        total += 1;
      }
    }
  }
  let shade = 0;
  for (let seen = counts[0]; seen < total * part && shade < 255; seen += counts[shade]) shade += 1;
  return shade;
}

/** The watermark of a page, when it has large pale letters; nothing for all other pages. */
export function behindText(picture: Picture): Behind | null {
  const { data, width, height } = picture;
  const { color, share } = paperOf(picture);
  // Light paper only: on photos and dark slides there is nothing to tell apart.
  if (share < PLAIN || Math.min(...color) < 200) return null;
  const size = width * height;
  const faint = new Uint8Array(size);
  const dark = new Uint8Array(size);
  /** How far each pixel is from the paper. */
  const aways = new Uint8Array(size);
  let count = 0;
  for (let at = 0; at < size; at += 1) {
    const from = at * 4;
    const away = Math.max(
      Math.abs(data[from] - color[0]),
      Math.abs(data[from + 1] - color[1]),
      Math.abs(data[from + 2] - color[2]),
    );
    aways[at] = away;
    // Coloured print is far from the paper in one colour only, but pale in the others.
    const darker = color[0] + color[1] + color[2] - data[from] - data[from + 1] - data[from + 2];
    if (darker >= DARK * 3 || away >= DARK * 1.6) dark[at] = 1;
    else if (away >= FAINT) {
      faint[at] = 1;
      count += 1;
    }
  }
  if (count < size * 0.004 || count > size * 0.35) return null;
  // The soft edges of print are pale as well.
  const around = grown(dark, width, height, 3);
  const layer = new Uint8Array(size);
  for (let at = 0; at < size; at += 1) if (faint[at] && !around[at]) layer[at] = 1;
  // Print that lies on a pale letter is a part of it: pale on two opposite sides.
  const filled = layer.slice();
  const across = (first: number, step: number, length: number, most: number) => {
    let last = -1;
    for (let along = 0; along < length; along += 1) {
      const at = first + along * step;
      if (layer[at]) {
        if (last >= 0 && along - last > 1 && along - last <= most) {
          for (let gap = last + 1; gap < along; gap += 1) filled[first + gap * step] = 1;
        }
        last = along;
      } else if (!around[at]) last = -1;
    }
  };
  for (let y = 0; y < height; y += 1) across(y * width, 1, width, GAP.across);
  for (let x = 0; x < width; x += 1) across(x, width, height, GAP.down);
  const black = new Uint8ClampedArray(size * 4).fill(255);
  for (let at = 0; at < size; at += 1) {
    if (filled[at]) black[at * 4] = black[at * 4 + 1] = black[at * 4 + 2] = 0;
  }
  const letters = { data: black, width, height };
  const spots = spotsOf(letters).filter((spot) => {
    const [high, wide] = [heightOf(spot), widthOf(spot)];
    const share = spot.ink / (high * wide);
    return high >= LARGE && share > 0.08 && share < 0.85 && wide < width * 0.6;
  });
  if (spots.length < 3 || spots.length > 60) return null;
  const without = { data: new Uint8ClampedArray(data), width, height };
  const own = grown(layer, width, height, 1);
  // Pale print on the watermark, such as grey text, is darker than the watermark itself and stays.
  const deepest = palest(aways, layer, spots, width, 0.9);
  const most = deepest + Math.max(8, deepest * 0.25);
  for (const spot of spots) {
    for (let y = spot.y0; y < spot.y1; y += 1) {
      for (let x = spot.x0; x < spot.x1; x += 1) {
        const at = y * width + x;
        if (!own[at] || dark[at] || aways[at] > most) continue;
        for (let channel = 0; channel < 3; channel += 1)
          without.data[at * 4 + channel] = color[channel];
      }
    }
  }
  return { letters, spots, without };
}
