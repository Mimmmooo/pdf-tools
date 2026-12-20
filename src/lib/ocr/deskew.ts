import type { Box } from "../annotations";
import type { Pixels } from "../pageColors";
import type { OcrLine } from "./ocrLines";

/** Scans and photos lean a little; more than this is meant to be so. */
const MOST_DEGREES = 8;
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

/**
 * Lines read from a picture that was turned by `-degrees` around its middle, back in their places
 * on the leaning picture. Sizes are in points, from the bottom left.
 */
export function leanAgain(
  lines: OcrLine[],
  degrees: number,
  width: number,
  height: number,
): OcrLine[] {
  if (degrees === 0) return lines;
  const cos = Math.cos((degrees * Math.PI) / 180);
  const sin = Math.sin((degrees * Math.PI) / 180);
  const turned = (x: number, y: number): [number, number] => {
    const [dx, dy] = [x - width / 2, y - height / 2];
    // Up is positive here, so going down to the right is a turn to the negative side.
    return [width / 2 + dx * cos + dy * sin, height / 2 - dx * sin + dy * cos];
  };
  const turnedBox = ([x1, y1, x2, y2]: Box): Box => {
    const [x, y] = turned((x1 + x2) / 2, (y1 + y2) / 2);
    return [x - (x2 - x1) / 2, y - (y2 - y1) / 2, x + (x2 - x1) / 2, y + (y2 - y1) / 2];
  };
  return lines.map((line) => {
    const words = line.words.map((word) => ({ ...word, box: turnedBox(word.box) }));
    const boxes = words.map((word) => word.box);
    const box: Box = [
      Math.min(...boxes.map((one) => one[0])),
      Math.min(...boxes.map((one) => one[1])),
      Math.max(...boxes.map((one) => one[2])),
      Math.max(...boxes.map((one) => one[3])),
    ];
    const [, baseline] = turned((line.box[0] + line.box[2]) / 2, line.baseline);
    return { ...line, words, box, x: box[0], width: box[2] - box[0], baseline };
  });
}
