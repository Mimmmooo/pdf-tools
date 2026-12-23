import { leanOf } from "./deskew";
import { evenOut } from "./evenOut";
import { heightOf, piecesOf, spotsOf, widthOf } from "./pieces";
import type { Piece } from "./pieces";
import { greyPicture } from "./pictureFile";
import { partOf, sidewaysPieces, turnPicture } from "./turns";
import type { Turn } from "./turns";
import { slantedRows } from "./slants";
import type { Slanted } from "./slants";
import { withoutRules, withoutStrikes } from "./strikes";
import { behindText } from "./watermark";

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
  /** Pieces that may run up or down; reading them tells. */
  sideways: Piece[];
  /** Whether it has far more spots than lines of text have letters, as photos do. */
  isGrainy: boolean;
  /** Signs and boards on a photo: places of one colour, which are read without what is around. */
  signs: Piece[];
  /** Rows of letters that may be text at a slant. */
  slanted: Slanted[];
  /** Pale letters behind the text, and the page without them. */
  behind?: { rows: Slanted[]; without: Picture };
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
  let { panels } = evenOut(picture);
  withoutStrikes(picture);
  const spots = spotsOf(picture);
  const pieces = piecesOf(picture, spots);
  // Lines that run up or down lean as much as the page does: measured with the page on its side.
  const isSideways = mostlySideways(pieces, sidewaysPieces(picture, spots));
  const isPhoto = isGrain(picture, spots.length, pieces);
  const lean = isPhoto ? 0 : leanOf(isSideways ? turnPicture(picture, 90) : picture);
  let pixels = picture;
  if (lean !== 0) {
    pixels = turned({ ...picture, data: original }, lean);
    panels = evenOut(pixels).panels;
    withoutStrikes(pixels);
    emptyCorners(pixels, lean);
  }
  // Measuring the lean needs them; reading does not.
  withoutRules(pixels);
  const behind = behindText({ ...picture, data: original });
  const rows = behind ? slantedRows(behind.letters, behind.spots, true) : [];
  const ready = piecesAndFile(pixels, true);
  return {
    key,
    lean,
    ...ready,
    signs: ready.isGrainy ? signsOf(pixels, panels.boxes) : [],
    ...(behind && rows.length > 0 && { behind: { rows, without: behind.without } }),
  };
}

/** The boards on a photo, without those that lie on others. */
function signsOf(photo: Picture, all: Piece[]): Piece[] {
  const boxes = all.filter(
    (box) => heightOf(box) * widthOf(box) < photo.width * photo.height * 0.7,
  );
  const holds = (one: Piece, other: Piece) =>
    one.x0 <= other.x0 && one.y0 <= other.y0 && one.x1 >= other.x1 && one.y1 >= other.y1;
  return boxes.filter((box, at) => !boxes.slice(0, at).some((other) => holds(other, box)));
}

/** A picture with fewer spots than this is not a photo with much on it. */
const FEWEST_GRAINS = 300;

/** Whether what looks like lines of text lies all over each other, as the grain of a photo does. */
const isGrain = ({ width, height }: Picture, spots: number, pieces: Piece[]) =>
  spots > FEWEST_GRAINS &&
  (areaOf(pieces) > width * height * 0.9 || spots > Math.max(1200, pieces.length * 150));

function piecesAndFile(pixels: Picture, anyWay: boolean) {
  const spots = spotsOf(pixels);
  const pieces = piecesOf(pixels, spots);
  return {
    pixels,
    pieces,
    sideways: anyWay ? sidewaysPieces(pixels, spots) : [],
    isGrainy: isGrain(pixels, spots.length, pieces),
    slanted: anyWay ? slantedRows(pixels, spots) : [],
    file: greyPicture(pixels),
  };
}

const areaOf = (pieces: Piece[]) =>
  pieces.reduce((sum, piece) => sum + heightOf(piece) * widthOf(piece), 0);

/** Whether nearly all text of a page lies in these places. */
export function mostlySideways(pieces: Piece[], sideways: Piece[]): boolean {
  if (sideways.length < 2) return false;
  const rest = pieces.filter(
    (piece) =>
      !sideways.some(
        (place) =>
          Math.min(place.x1, piece.x1) - Math.max(place.x0, piece.x0) > 0 &&
          Math.min(place.y1, piece.y1) - Math.max(place.y0, piece.y0) > 0,
      ),
  );
  return areaOf(rest) < areaOf(sideways) * 0.1;
}

/** A part of a picture made ready, or what is left without it, turned so that its text is level. */
export interface Part {
  places: Piece[];
  /** Whether what is in the places stays, or all the rest. */
  keep: boolean;
  turn?: Turn;
}

export function cutOut(picture: Picture, { places, keep, turn }: Part): Prepared {
  const part = partOf(picture, places, keep);
  return {
    key: "",
    lean: 0,
    signs: [],
    ...piecesAndFile(turn ? turnPicture(part, turn) : part, false),
  };
}
