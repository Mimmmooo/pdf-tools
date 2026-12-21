import type { Pixels } from "../pageColors";

/** Scans and photos lean a little; more than this is meant to be so. */
const MOST_DEGREES = 20;
/** Leaning less than this does no harm. */
const LEAST_DEGREES = 0.3;
/** Width and height of the small copy the angle is measured on. */
const SIDE = 1000;

/** Ink of an evened-out picture, in squares of `step` pixels. */
function inkOf({ data, width, height }: Pixels, step: number) {
  const points: Array<[x: number, y: number, ink: number]> = [];
  const columns = Math.floor(width / step);
  const rows = Math.floor(height / step);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      let sum = 0;
      for (let y = row * step; y < (row + 1) * step; y += 1) {
        for (let x = column * step; x < (column + 1) * step; x += 1) {
          sum += 255 - data[(y * width + x) * 4];
        }
      }
      const ink = sum / (step * step);
      if (ink > 40) points.push([column - columns / 2, row, ink]);
    }
  }
  return { points, columns, rows };
}

/**
 * How many degrees the lines of text lean, positive when they go down to the right. Level rows
 * of letters and the gaps between them differ the most, so the angle that makes the sharpest
 * rows is taken. Gives 0 for a straight picture, and when no angle is clearly better.
 */
export function leanOf(pixels: Pixels): number {
  const step = Math.max(1, Math.round(Math.max(pixels.width, pixels.height) / SIDE));
  const { points, columns, rows } = inkOf(pixels, step);
  if (points.length < 200) return 0;
  const margin = Math.ceil((columns / 2) * Math.tan((MOST_DEGREES * Math.PI) / 180)) + 2;
  const sums = new Float64Array(rows + margin * 2);
  const sharpness = (degrees: number) => {
    sums.fill(0);
    const slope = Math.tan((degrees * Math.PI) / 180);
    for (const [x, y, ink] of points) {
      // Shared between two rows, so that small angles count too.
      const at = y - x * slope + margin;
      const row = Math.floor(at);
      sums[row] += ink * (row + 1 - at);
      sums[row + 1] += ink * (at - row);
    }
    let total = 0;
    for (let row = 1; row < sums.length; row += 1) total += (sums[row] - sums[row - 1]) ** 2;
    return total;
  };
  const best = (angles: number[]) => {
    const scores = angles.map(sharpness);
    return angles[scores.indexOf(Math.max(...scores))];
  };
  const around = (middle: number, reach: number, by: number) =>
    Array.from({ length: Math.round((reach * 2) / by) + 1 }, (_, i) => middle - reach + i * by);
  const rough = best(around(0, MOST_DEGREES - 0.5, 0.5));
  const angle = best(around(rough, 0.4, 0.1));
  if (Math.abs(angle) < LEAST_DEGREES || sharpness(angle) < sharpness(0) * 1.1) return 0;
  return angle;
}
