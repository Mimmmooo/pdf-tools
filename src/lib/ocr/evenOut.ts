import type { Pixels } from "../pageColors";
import { panelAt, panelsOf, shadeAt } from "./panels";
import type { Panels } from "./panels";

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
function backgroundOf({ data, width, height }: Pixels, panels: Panels): Background {
  const columns = Math.ceil(width / TILE);
  const rows = Math.ceil(height / TILE);
  const counts = new Uint16Array(columns * rows * 3 * BINS);
  for (let y = 0; y < height; y += 3) {
    const row = Math.floor(y / TILE) * columns;
    for (let x = 0; x < width; x += 3) {
      // Panels have their own colour, which would stain what is around them.
      if (panelAt(panels, x, y) >= 0) continue;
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

/** Faint letters are made this much darker at most. */
const MOST_GAIN = 4;
/** Ink fainter than this is dirt and the grain of the paper. */
const FAINT = 0.12;

/** This much of all ink is taken for dirt. */
const DIRT = 0.04;

/** The two squares whose middles a pixel lies between, and how near it is to the second. */
function between(pixel: number, squares: number): [first: number, second: number, part: number] {
  const at = Math.max(0, Math.min(squares - 1, (pixel + 0.5) / TILE - 0.5));
  const first = Math.floor(at);
  return [first, Math.min(squares - 1, first + 1), at - first];
}

/** How much darker the ink around each square has to be to look like print. */
function gainsOf(ink: Float32Array, width: number, height: number) {
  const columns = Math.ceil(width / TILE);
  const rows = Math.ceil(height / TILE);
  const counts = new Uint16Array(columns * rows * BINS);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const shade = Math.min(BINS - 1, (ink[y * width + x] * BINS) | 0);
      const tile = ((y / TILE) | 0) * columns + ((x / TILE) | 0);
      counts[tile * BINS + shade] += 1;
    }
  }
  const gains = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      // The darkest ink here: that of a few dozen pixels, not of one speck.
      let left = TILE;
      let bin = BINS - 1;
      for (; bin > 0 && left > 0; bin -= 1) {
        for (let r = Math.max(0, row - 1); r <= Math.min(rows - 1, row + 1); r += 1) {
          for (let c = Math.max(0, column - 1); c <= Math.min(columns - 1, column + 1); c += 1) {
            left -= counts[(r * columns + c) * BINS + bin];
          }
        }
      }
      const darkest = (bin + 1) / BINS;
      gains[row * columns + column] =
        darkest < FAINT ? 1 : Math.max(1, Math.min(MOST_GAIN, 0.8 / darkest));
    }
  }
  return gains;
}

/**
 * The picture as dark letters on plain white, whatever it had behind them: what differs from the
 * colour around it counts as ink, so shadows and gradients go away, and light letters on a dark
 * ground read as well as dark ones. Changes the pixels in place. Tells whether the background
 * was uneven, and which places of one colour it had.
 */
export function evenOut(pixels: Pixels & { data: Uint8ClampedArray }): {
  isUneven: boolean;
  panels: Panels;
} {
  const { data, width, height } = pixels;
  const panels = panelsOf(pixels);
  const background = backgroundOf(pixels, panels);
  const inks = new Float32Array(width * height);
  const { columns, rows, colors } = background;
  // Where each column and row of pixels lies between the middles of two squares.
  const lefts = new Int32Array(width);
  const rights = new Int32Array(width);
  const us = new Float64Array(width);
  for (let x = 0; x < width; x += 1) [lefts[x], rights[x], us[x]] = between(x, columns);
  // The background along each row of squares, between their middles, worked out once.
  const across = new Float64Array(rows * width * 3);
  for (let row = 0; row < rows; row += 1) {
    for (let x = 0; x < width; x += 1) {
      const [left, right, u] = [lefts[x], rights[x], us[x]];
      for (let channel = 0; channel < 3; channel += 1) {
        across[(row * width + x) * 3 + channel] =
          colors[(row * columns + left) * 3 + channel] * (1 - u) +
          colors[(row * columns + right) * 3 + channel] * u;
      }
    }
  }
  for (let y = 0; y < height; y += 1) {
    const [top, below, v] = between(y, rows);
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      const panel = panels.colors[panelAt(panels, x, y)];
      let ink = 0;
      for (let channel = 0; channel < 3; channel += 1) {
        const behind = panel
          ? shadeAt(panel[channel], x, y)
          : across[(top * width + x) * 3 + channel] * (1 - v) +
            across[(below * width + x) * 3 + channel] * v;
        // In the shade, letters differ less from the paper too.
        const most = Math.max(behind, 255 - behind);
        ink = Math.max(ink, Math.abs(data[at + channel] - behind) / most);
      }
      inks[y * width + x] = ink;
    }
  }
  const gains = gainsOf(inks, width, height);
  const gained = new Float64Array(rows * width);
  for (let row = 0; row < rows; row += 1) {
    for (let x = 0; x < width; x += 1) {
      gained[row * width + x] =
        gains[row * columns + lefts[x]] * (1 - us[x]) + gains[row * columns + rights[x]] * us[x];
    }
  }
  for (let y = 0; y < height; y += 1) {
    const [top, below, v] = between(y, rows);
    for (let x = 0; x < width; x += 1) {
      const gain = gained[top * width + x] * (1 - v) + gained[below * width + x] * v;
      // What is left of shadows must not be made darker along with the letters.
      const ink = Math.max(0, inks[y * width + x] - DIRT) * gain;
      const at = (y * width + x) * 4;
      data[at] = data[at + 1] = data[at + 2] = 255 - Math.min(1, ink * 1.25) * 255;
    }
  }
  return { isUneven: isUneven(background), panels };
}
