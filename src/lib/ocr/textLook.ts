import { cssFontStack } from "../annotations";
import type { FontFamily } from "../annotations";
import { sampleTextColors } from "../pageColors";
import type { Pixels } from "../pageColors";

/**
 * What kind of font the letters in a picture are set in. The text is drawn in each kind and laid
 * over the letters of the picture; the one that fits best wins.
 */
export interface TextLook {
  font: FontFamily;
  bold: boolean;
}

/** Letters as darkness from 0 to 1, cut to their ink. */
interface Ink {
  data: Float32Array;
  width: number;
  height: number;
}

/** Height that letters are compared at, in pixels. */
const ROWS = 28;

/** The letters of an area, from how much each pixel stands out; null when there are none. */
export function inkOf(pixels: Pixels): Ink | null {
  const { data, width, height } = pixels;
  const { background, text } = sampleTextColors(pixels);
  const rgb = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  const [from, to] = [rgb(background), rgb(text)];
  const way = to.map((value, c) => value - from[c]);
  const length = way.reduce((sum, value) => sum + value * value, 0);
  if (length < 900) return null;
  const all = new Float32Array(width * height);
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      const along = way.reduce((sum, value, c) => sum + value * (data[at + c] - from[c]), 0);
      const dark = Math.max(0, Math.min(1, along / length));
      all[y * width + x] = dark;
      if (dark < 0.4) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (right <= left || bottom <= top) return null;
  const ink = {
    data: new Float32Array((right - left + 1) * (bottom - top + 1)),
    width: right - left + 1,
    height: bottom - top + 1,
  };
  for (let y = 0; y < ink.height; y += 1) {
    for (let x = 0; x < ink.width; x += 1) {
      ink.data[y * ink.width + x] = all[(y + top) * width + x + left];
    }
  }
  return ink;
}

/** The ink stretched or shrunk to a size, each new pixel the average of those it covers. */
function resized(ink: Ink, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const y0 = Math.floor((y * ink.height) / height);
    const y1 = Math.max(y0 + 1, Math.ceil(((y + 1) * ink.height) / height));
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.floor((x * ink.width) / width);
      const x1 = Math.max(x0 + 1, Math.ceil(((x + 1) * ink.width) / width));
      let sum = 0;
      for (let v = y0; v < y1; v += 1) {
        for (let u = x0; u < x1; u += 1) sum += ink.data[v * ink.width + u];
      }
      out[y * width + x] = sum / ((y1 - y0) * (x1 - x0));
    }
  }
  return out;
}

/** How different two pieces of text look: 0 when they are the same. */
export function inkDifference(one: Ink, other: Ink): number {
  const shape = one.width / one.height;
  const width = Math.max(8, Math.min(900, Math.round(ROWS * shape)));
  const [a, b] = [resized(one, width, ROWS), resized(other, width, ROWS)];
  let apart = 0;
  let total = 0;
  a.forEach((value, index) => {
    apart += Math.abs(value - b[index]);
    total += value + b[index];
  });
  const stretched = Math.abs(Math.log(shape / (other.width / other.height)));
  return apart / Math.max(1, total) + stretched;
}

/** The kind of font that fits letters in a picture best; null when they cannot be told. */
export function lookOfText(text: string, pixels: Pixels): TextLook | null {
  const letters = inkOf(pixels);
  if (!letters) return null;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  let best: TextLook | null = null;
  let least = Infinity;
  for (const font of ["sans", "serif", "mono"] as const) {
    for (const bold of [false, true]) {
      const style = `${bold ? "bold " : ""}40px ${cssFontStack({ font })}`;
      context.font = style;
      canvas.width = Math.min(4000, Math.ceil(context.measureText(text).width) + 40);
      canvas.height = 100;
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = "#000000";
      context.font = style;
      context.fillText(text, 20, 65);
      const drawn = inkOf(context.getImageData(0, 0, canvas.width, canvas.height));
      const difference = drawn ? inkDifference(letters, drawn) : Infinity;
      if (difference >= least) continue;
      least = difference;
      best = { font, bold };
    }
  }
  canvas.width = 0;
  return best;
}
