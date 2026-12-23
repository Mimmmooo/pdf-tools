import type { Box } from "./annotations";
import { drawnText } from "./convert/banglaPieces";
import type { DrawnText } from "./convert/banglaPieces";
import type { Matrix } from "./convert/pageShapes";
import { paintedPictures } from "./pageObjects";
import type { PaintedPicture } from "./pageObjects";
import type { PDFPageProxy } from "./pdfjs";

/** Says whether the text in a place is hidden under a picture painted over it. */
export type HiddenText = (box: Box) => boolean;

export const NOTHING_HIDDEN: HiddenText = () => false;

/** What a page tells of the order its text and pictures are painted in. */
export interface Layers {
  hidden: HiddenText;
  /** The place among the drawing steps of the text drawn last in a place, if any is drawn to be
   * seen there. Text drawn invisibly goes with the picture it was read from, wherever it is. */
  drawnAt: (box: Box) => number | null;
}

export const NO_LAYERS: Layers = { hidden: NOTHING_HIDDEN, drawnAt: () => null };

/** The pieces of text drawn in a place. */
const piecesIn = (shown: DrawnText["shown"], box: Box) =>
  shown.filter(
    (piece) =>
      piece.y >= box[1] - 0.5 &&
      piece.y <= box[3] + 0.5 &&
      Math.min(piece.to, box[2]) - Math.max(piece.from, box[0]) > 0,
  );

const areaOf = ([x1, y1, x2, y2]: Box) => Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
const common = (a: Box, b: Box): Box => [
  Math.max(a[0], b[0]),
  Math.max(a[1], b[1]),
  Math.min(a[2], b[2]),
  Math.min(a[3], b[3]),
];

/** A picture covers what lies under it where this much of its pixels or more are solid. */
const SOLID = 0.85;
/** Points looked at along each side of a place in a picture. */
const SAMPLES = 12;

interface Pixels {
  width: number;
  height: number;
  /** pdf.js's kinds: 1 is black and white, 2 colour, 3 colour with see-through parts. */
  kind?: number;
  data?: Uint8Array | Uint8ClampedArray;
  bitmap?: CanvasImageSource & { width: number; height: number };
}

type Objects = Pick<PDFPageProxy["objs"], "has" | "get">;

/** The pixels pdf.js keeps of a picture of the page, when it has them. */
function pixelsOf(image: unknown, page: { objs: Objects; commonObjs: Objects }): Pixels | null {
  if (image && typeof image === "object") return image as Pixels;
  if (typeof image !== "string") return null;
  const objects = image.startsWith("g_") ? page.commonObjs : page.objs;
  try {
    return objects.has(image) ? (objects.get(image) as Pixels) : null;
  } catch {
    return null;
  }
}

/** How long to wait for pdf.js to send the pixels of a picture, which come after its drawing. */
const PIXELS_WAIT = 8000;

/** Resolves once pdf.js has the pixels of a picture, or has waited long enough for them. */
function pixelsReady(image: unknown, page: { objs: Objects; commonObjs: Objects }) {
  if (typeof image !== "string") return Promise.resolve();
  const objects = image.startsWith("g_") ? page.commonObjs : page.objs;
  if (objects.has(image)) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, PIXELS_WAIT);
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    try {
      objects.get(image, done);
    } catch {
      done();
    }
  });
}

/** Where a place of the page lies in a picture's pixels, from its left and top. */
function inPixels(place: Box, matrix: Matrix, width: number, height: number): Box | null {
  const [a, b, c, d, e, f] = matrix;
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-9) return null;
  const corners = [
    [place[0], place[1]],
    [place[2], place[1]],
    [place[0], place[3]],
    [place[2], place[3]],
  ].map(([x, y]) => {
    const u = (d * (x - e) - c * (y - f)) / det;
    const v = (-b * (x - e) + a * (y - f)) / det;
    return [u * width, (1 - v) * height];
  });
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  const box: Box = [
    Math.max(0, Math.min(...xs)),
    Math.max(0, Math.min(...ys)),
    Math.min(width, Math.max(...xs)),
    Math.min(height, Math.max(...ys)),
  ];
  return box[2] > box[0] && box[3] > box[1] ? box : null;
}

/**
 * Whether a picture is solid over a place of the page, so nothing under it shows. Pictures
 * without see-through parts are; when their pixels cannot be looked at, it cannot be told.
 */
function solidOver(
  picture: PaintedPicture,
  place: Box,
  page: { objs: Objects; commonObjs: Objects },
): boolean {
  const pixels = pixelsOf(picture.image, page);
  if (!pixels) return false;
  if (pixels.data && pixels.kind !== 3) return true;
  const area = inPixels(place, picture.matrix, pixels.width, pixels.height);
  if (!area) return false;
  const [x1, y1, x2, y2] = area;
  const alphas: number[] = [];
  if (pixels.data) {
    for (let row = 0; row < SAMPLES; row += 1) {
      for (let column = 0; column < SAMPLES; column += 1) {
        const x = Math.min(
          pixels.width - 1,
          Math.floor(x1 + ((column + 0.5) / SAMPLES) * (x2 - x1)),
        );
        const y = Math.min(pixels.height - 1, Math.floor(y1 + ((row + 0.5) / SAMPLES) * (y2 - y1)));
        alphas.push(pixels.data[(y * pixels.width + x) * 4 + 3]);
      }
    }
  } else if (pixels.bitmap) {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = SAMPLES;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) return false;
      context.drawImage(pixels.bitmap, x1, y1, x2 - x1, y2 - y1, 0, 0, SAMPLES, SAMPLES);
      const { data } = context.getImageData(0, 0, SAMPLES, SAMPLES);
      for (let at = 3; at < data.length; at += 4) alphas.push(data[at]);
    } catch {
      return false;
    }
  } else return false;
  return alphas.filter((alpha) => alpha >= 200).length >= alphas.length * SOLID;
}

/**
 * Which text of a page is hidden under a picture that the page paints after it, as a picture put
 * over a paragraph hides that paragraph. Such text cannot be seen, so it is neither taken hold
 * of nor taken for the picture's own text. Text drawn invisibly, as read text often is, is never
 * hidden this way, and neither is text under see-through pictures such as watermarks.
 */
export async function hiddenText(
  page: { objs: Objects; commonObjs: Objects },
  fnArray: number[],
  argsArray: unknown[][],
  view: Box,
  drawn: Pick<DrawnText, "shown"> = drawnText(fnArray, argsArray),
): Promise<HiddenText> {
  // The pictures painted over text that can be seen: only they can hide some.
  const pictures = paintedPictures(fnArray, argsArray, view).filter(
    (picture) =>
      !picture.clear &&
      drawn.shown.some(
        (piece) =>
          piece.seen &&
          piece.order < picture.order &&
          piece.y >= picture.box[1] &&
          piece.y <= picture.box[3] &&
          Math.min(piece.to, picture.box[2]) > Math.max(piece.from, picture.box[0]),
      ),
  );
  if (pictures.length === 0) return NOTHING_HIDDEN;
  // Their pixels tell where they are solid.
  await Promise.all(pictures.map((picture) => pixelsReady(picture.image, page)));
  const solid = new Map<string, boolean>();
  return (box) => {
    // The pieces of text drawn in that place: the one drawn last decides.
    const pieces = piecesIn(drawn.shown, box);
    if (pieces.length === 0 || !pieces.every((piece) => piece.seen)) return false;
    const last = Math.max(...pieces.map((piece) => piece.order));
    return pictures.some((picture) => {
      if (picture.order < last) return false;
      const over = common(picture.box, box);
      if (areaOf(over) < areaOf(box) * 0.8) return false;
      const key = `${picture.order}:${over.map((value) => value.toFixed(1)).join(",")}`;
      if (!solid.has(key)) solid.set(key, solidOver(picture, over, page));
      return solid.get(key)!;
    });
  };
}

const known = new WeakMap<PDFPageProxy, Promise<Layers>>();

/** The order a page paints its text and pictures in, worked out once for each page. */
export function layersOf(page: PDFPageProxy): Promise<Layers> {
  let found = known.get(page);
  if (!found) {
    found = page
      .getOperatorList()
      .then(async ({ fnArray, argsArray }): Promise<Layers> => {
        const args = argsArray as unknown[][];
        const drawn = drawnText(fnArray, args);
        return {
          hidden: await hiddenText(page, fnArray, args, page.view as Box, drawn),
          drawnAt: (box) => {
            const pieces = piecesIn(drawn.shown, box).filter((piece) => piece.seen);
            return pieces.length ? Math.max(...pieces.map((piece) => piece.order)) : null;
          },
        };
      })
      .catch(() => NO_LAYERS);
    known.set(page, found);
  }
  return found;
}

/** The text of a page hidden under its pictures. */
export const hiddenTextOf = async (page: PDFPageProxy) => (await layersOf(page)).hidden;
