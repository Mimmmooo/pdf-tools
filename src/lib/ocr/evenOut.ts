import type { Pixels } from "../pageColors";

/** Side of the squares the background is measured in, in pixels (a few letters wide). */
const TILE = 32;
/** Squares around each one that count for its background. */
const REACH = 2;
/** Shades a colour channel is sorted into. */
const BINS = 64;

interface Background {
  columns: number;
  rows: number;
  /** Red, green and blue of every square's background. */
  colors: Float32Array;
}

/** The colour behind the text all over a picture: the middle one around each square. */
function backgroundOf({ data, width, height }: Pixels): Background {
  const columns = Math.ceil(width / TILE);
  const rows = Math.ceil(height / TILE);
  const counts = new Uint16Array(columns * rows * 3 * BINS);
  for (let y = 0; y < height; y += 3) {
    const row = Math.floor(y / TILE) * columns;
    for (let x = 0; x < width; x += 3) {
      const at = (y * width + x) * 4;
      const tile = (row + Math.floor(x / TILE)) * 3 * BINS;
      for (let channel = 0; channel < 3; channel += 1) {
        counts[tile + channel * BINS + (data[at + channel] >> 2)] += 1;
      }
    }
  }
  const colors = new Float32Array(columns * rows * 3);
  const sums = new Uint32Array(BINS);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      for (let channel = 0; channel < 3; channel += 1) {
        sums.fill(0);
        let total = 0;
        for (let r = Math.max(0, row - REACH); r <= Math.min(rows - 1, row + REACH); r += 1) {
          const first = Math.max(0, column - REACH);
          for (let c = first; c <= Math.min(columns - 1, column + REACH); c += 1) {
            const from = ((r * columns + c) * 3 + channel) * BINS;
            for (let bin = 0; bin < BINS; bin += 1) {
              sums[bin] += counts[from + bin];
              total += counts[from + bin];
            }
          }
        }
        let bin = 0;
        for (let seen = sums[0]; seen * 2 < total && bin < BINS - 1; seen += sums[bin]) bin += 1;
        colors[(row * columns + column) * 3 + channel] = bin * 4 + 2;
      }
    }
  }
  return { columns, rows, colors };
}

/** Whether the background changes over the picture: shadows, gradients, photos. */
function isUneven({ colors }: Background): boolean {
  const spread = [0, 1, 2].map((channel) => {
    const shades: number[] = [];
    for (let at = channel; at < colors.length; at += 3) shades.push(colors[at]);
    shades.sort((a, b) => a - b);
    return shades[Math.floor(shades.length * 0.95)] - shades[Math.floor(shades.length * 0.05)];
  });
  return Math.max(...spread) > 20;
}

/**
 * The picture as dark letters on plain white, whatever it had behind them: what differs from the
 * colour around it counts as ink, so shadows and gradients go away, and light letters on a dark
 * ground read as well as dark ones. Changes the pixels in place. Tells whether the background
 * was uneven.
 */
export function evenOut(pixels: Pixels & { data: Uint8ClampedArray }): boolean {
  const { data, width, height } = pixels;
  const background = backgroundOf(pixels);
  const { columns, rows, colors } = background;
  for (let y = 0; y < height; y += 1) {
    const down = Math.max(0, Math.min(rows - 1, (y + 0.5) / TILE - 0.5));
    const top = Math.floor(down);
    const below = Math.min(rows - 1, top + 1);
    const v = down - top;
    for (let x = 0; x < width; x += 1) {
      const across = Math.max(0, Math.min(columns - 1, (x + 0.5) / TILE - 0.5));
      const left = Math.floor(across);
      const right = Math.min(columns - 1, left + 1);
      const u = across - left;
      const at = (y * width + x) * 4;
      let ink = 0;
      for (let channel = 0; channel < 3; channel += 1) {
        const one = colors[(top * columns + left) * 3 + channel];
        const two = colors[(top * columns + right) * 3 + channel];
        const three = colors[(below * columns + left) * 3 + channel];
        const four = colors[(below * columns + right) * 3 + channel];
        const behind = (one * (1 - u) + two * u) * (1 - v) + (three * (1 - u) + four * u) * v;
        // In the shade, letters differ less from the paper too.
        const most = Math.max(behind, 255 - behind);
        ink = Math.max(ink, Math.abs(data[at + channel] - behind) / most);
      }
      const shade = 255 - Math.min(1, ink * 1.25) * 255;
      data[at] = data[at + 1] = data[at + 2] = shade;
    }
  }
  return isUneven(background);
}
