import type { Pixels } from "../pageColors";
import type { RecognizedBlock } from "./ocrLines";
import type { Piece } from "./pieces";

/**
 * The parts of reading Latin text with the second engine (a PaddleOCR model) that need no engine:
 * a piece of the picture as the model takes it, and the letters it gives back as words.
 */

/** Height of the pictures the model reads, in its pixels. */
export const HEIGHT = 48;
/** Room around a piece, in its heights; the model reads text with a little space around best. */
const MARGIN = 0.25;
/** Letters this many times further apart than usual have a space between them. */
const WIDE_SPACE = 2.5;
/** The widest picture given to the model; longer lines are rare and slow. */
const WIDEST = 4000;

/** A piece of a picture as the model takes it: red, green and blue planes from -1 to 1. */
export interface Crop {
  data: Float32Array;
  width: number;
  /** Where it starts in the picture, and picture pixels per model pixel. */
  left: number;
  top: number;
  scale: number;
}

/** For each pixel of a line `wanted` long, the pixels of one `length` long it is made of. */
function weightsOf(length: number, wanted: number, start: number) {
  const step = length / wanted;
  return Array.from({ length: wanted }, (_, at) => {
    const parts: Array<[pixel: number, weight: number]> = [];
    if (step > 1) {
      // Smaller: the average of what it covers.
      const [from, to] = [start + at * step, start + (at + 1) * step];
      for (let pixel = Math.floor(from); pixel < to; pixel += 1) {
        const weight = Math.min(to, pixel + 1) - Math.max(from, pixel);
        if (weight > 0) parts.push([pixel, weight / step]);
      }
    } else {
      // Larger: between the two nearest.
      const middle = start + (at + 0.5) * step - 0.5;
      const first = Math.floor(middle);
      parts.push([first, 1 - (middle - first)], [first + 1, middle - first]);
    }
    return parts;
  });
}

/**
 * A piece of a grey picture, with a little of what is around it, scaled to the model's height.
 * `blank` is white paper added on both sides, in heights of the piece.
 */
export function cropOf({ data, width, height }: Pixels, piece: Piece, blank = 0): Crop {
  const margin = Math.round((piece.y1 - piece.y0) * MARGIN);
  const aside = margin + Math.round((piece.y1 - piece.y0) * blank);
  const [left, top] = [piece.x0 - aside, piece.y0 - margin];
  const [wide, high] = [piece.x1 - piece.x0 + aside * 2, piece.y1 - piece.y0 + margin * 2];
  const scale = high / HEIGHT;
  const outWidth = Math.max(8, Math.min(WIDEST, Math.round(wide / scale)));
  // Outside the picture is white paper, and so is the added room.
  const [first, last] = [Math.max(0, piece.x0 - margin), Math.min(width, piece.x1 + margin)];
  const shade = (x: number, y: number) =>
    x < first || y < 0 || x >= last || y >= height ? 255 : data[(y * width + x) * 4];
  const across = weightsOf(wide, outWidth, left);
  const down = weightsOf(high, HEIGHT, top);
  const rows = new Float32Array(high * outWidth);
  for (let y = 0; y < high; y += 1) {
    for (let x = 0; x < outWidth; x += 1) {
      let sum = 0;
      for (const [pixel, weight] of across[x]) sum += shade(pixel, top + y) * weight;
      rows[y * outWidth + x] = sum;
    }
  }
  const plane = HEIGHT * outWidth;
  const out = new Float32Array(plane * 3);
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < outWidth; x += 1) {
      let sum = 0;
      for (const [pixel, weight] of down[y]) {
        sum +=
          (pixel < top || pixel >= top + high ? 255 : rows[(pixel - top) * outWidth + x]) * weight;
      }
      const value = sum / 127.5 - 1;
      out[y * outWidth + x] =
        out[plane + y * outWidth + x] =
        out[plane * 2 + y * outWidth + x] =
          value;
    }
  }
  return { data: out, width: outWidth, left, top, scale };
}

/** A letter the model found, at one of its steps along the line, and how sure it is (0 to 1). */
export interface Letter {
  text: string;
  step: number;
  confidence: number;
}

/**
 * The letters in the model's scores: at every step along the line, how likely each letter of
 * `alphabet` is. Class 0 is "no letter"; a letter that goes on over several steps counts once.
 */
export function decode(
  scores: ArrayLike<number>,
  steps: number,
  classes: number,
  alphabet: readonly string[],
): Letter[] {
  const letters: Letter[] = [];
  let before = 0;
  for (let step = 0; step < steps; step += 1) {
    let best = 0;
    for (let index = 1; index < classes; index += 1) {
      if (scores[step * classes + index] > scores[step * classes + best]) best = index;
    }
    if (best !== 0 && best !== before) {
      letters.push({
        text: alphabet[best] ?? "",
        step,
        confidence: scores[step * classes + best],
      });
    }
    before = best;
  }
  return letters;
}

/**
 * What the model read in a piece, as the recognition engine gives its results, in pixels of the
 * picture: one line of words. `steps` is how many steps the model made along the crop.
 */
export function blockOf(letters: Letter[], steps: number, crop: Crop, piece: Piece) {
  const stepWidth = (crop.width / steps) * crop.scale;
  const words: RecognizedBlock["paragraphs"][number]["lines"][number]["words"] = [];
  // The model sometimes leaves out a wide space, as between two buttons.
  const gaps = letters.slice(1).map((letter, at) => letter.step - letters[at].step);
  const usual = [...gaps].sort((a, b) => a - b)[gaps.length >> 1] ?? 0;
  const space = { text: " ", step: 0, confidence: 1 };
  const spaced = letters.flatMap((letter, at) =>
    at > 0 && gaps[at - 1] >= Math.max(WIDE_SPACE * usual, 4) && letters[at - 1].text !== " "
      ? [space, letter]
      : [letter],
  );
  let word: Letter[] = [];
  for (const letter of [...spaced, { ...space, step: steps }]) {
    if (letter.text.trim()) {
      word.push(letter);
      continue;
    }
    if (word.length > 0) {
      const x0 = crop.left + word[0].step * stepWidth;
      const x1 = crop.left + (word[word.length - 1].step + 1) * stepWidth;
      words.push({
        text: word.map(({ text }) => text).join(""),
        bbox: {
          x0: Math.max(piece.x0, Math.round(x0)),
          y0: piece.y0,
          x1: Math.min(piece.x1, Math.round(x1)),
          y1: piece.y1,
        },
        confidence: Math.min(...word.map(({ confidence }) => confidence)) * 100,
      });
    }
    word = [];
  }
  if (words.length === 0) return undefined;
  const bbox = { x0: piece.x0, y0: piece.y0, x1: piece.x1, y1: piece.y1 };
  const confidence = words.reduce((sum, { confidence }) => sum + confidence, 0) / words.length;
  const block: RecognizedBlock = {
    bbox,
    paragraphs: [{ lines: [{ bbox, baseline: bbox, confidence, words }] }],
  };
  return block;
}
