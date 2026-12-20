import { leanOf } from "./deskew";
import { evenOut } from "./evenOut";
import { piecesOf } from "./pieces";
import type { Piece } from "./pieces";
import { greyPicture } from "./pictureFile";

/**
 * Everything done to a page's picture before it is read: evened out, straightened, its pieces of
 * text found. It is pure work on pixels, so it runs away from the page (`prepareWorker.ts`).
 */

export interface Picture {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface Prepared {
  /** What was on the picture, as a short number: the same picture is not read twice. */
  key: string;
  /** The evened-out picture, level; dark letters on white. */
  pixels: Picture;
  /** How far the page leaned, in degrees. */
  lean: number;
  pieces: Piece[];
  /** `pixels` as a picture file for the recognition engine. */
  file: Uint8Array;
}

/** A short number for a picture's pixels. */
export function pictureKey({ data, width, height }: Picture): string {
  const words = new Uint32Array(data.buffer, data.byteOffset, data.length >> 2);
  let one = 0x811c9dc5;
  let two = 0x1b873593;
  for (const word of words) {
    one = Math.imul(one ^ word, 0x01000193);
    two = Math.imul(two ^ word, 0xcc9e2d51) ^ (two >>> 15);
  }
  return `${width}x${height}:${one >>> 0}:${two >>> 0}`;
}

/**
 * A picture turned around its middle so that its lines are level. The corners that the turned
 * picture leaves open keep what was there, about the colour of what is beside them.
 */
export function turned({ data, width, height }: Picture, lean: number): Picture {
  const out = new Uint8ClampedArray(data);
  const [sin, cos] = [Math.sin((lean * Math.PI) / 180), Math.cos((lean * Math.PI) / 180)];
  const [middleX, middleY] = [width / 2, height / 2];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [across, down] = [x + 0.5 - middleX, y + 0.5 - middleY];
      const fromX = cos * across - sin * down + middleX - 0.5;
      const fromY = sin * across + cos * down + middleY - 0.5;
      if (fromX < 0 || fromY < 0 || fromX > width - 1 || fromY > height - 1) continue;
      const [left, top] = [Math.floor(fromX), Math.floor(fromY)];
      const [right, below] = [Math.min(width - 1, left + 1), Math.min(height - 1, top + 1)];
      const [u, v] = [fromX - left, fromY - top];
      const at = (y * width + x) * 4;
      for (let channel = 0; channel < 4; channel += 1) {
        const shade = (column: number, row: number) => data[(row * width + column) * 4 + channel];
        out[at + channel] =
          (shade(left, top) * (1 - u) + shade(right, top) * u) * (1 - v) +
          (shade(left, below) * (1 - u) + shade(right, below) * u) * v;
      }
    }
  }
  return { data: out, width, height };
}

/** Nothing is read in the corners that `turned` left open. */
export function emptyCorners({ data, width, height }: Picture, lean: number) {
  const [sin, cos] = [Math.sin((lean * Math.PI) / 180), Math.cos((lean * Math.PI) / 180)];
  const [right, bottom] = [width / 2 - 2, height / 2 - 2];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [across, down] = [x + 0.5 - width / 2, y + 0.5 - height / 2];
      const isInside =
        Math.abs(across * cos - down * sin) < right && Math.abs(across * sin + down * cos) < bottom;
      if (!isInside) data.fill(255, (y * width + x) * 4, (y * width + x) * 4 + 4);
    }
  }
}

/** A page's picture, whose key is `key`, made ready to be read. Changes its pixels. */
export function prepare(picture: Picture, key: string): Prepared {
  // Buttons and table headers are found where they stand level, so a leaning page starts afresh.
  const original = new Uint8ClampedArray(picture.data);
  evenOut(picture);
  const lean = leanOf(picture);
  let pixels = picture;
  if (lean !== 0) {
    pixels = turned({ ...picture, data: original }, lean);
    evenOut(pixels);
    emptyCorners(pixels, lean);
  }
  return { key, pixels, lean, pieces: piecesOf(pixels), file: greyPicture(pixels) };
}
