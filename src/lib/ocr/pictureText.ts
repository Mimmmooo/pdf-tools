import type { Box } from "../annotations";
import { apply, imageBoxes, multiply, shownMatrix } from "../convert/pageShapes";
import type { Matrix } from "../convert/pageShapes";
import { pdfjsLib } from "../pdfjs";
import type { PDFPageProxy } from "../pdfjs";
import { READ_TEXT_FONT } from "../pdf/blankFont";
import type { PlacedWord } from "../pdf/pdfTextLayer";
import type { SearchTextItem } from "../textSearch";
import { hiddenText } from "../underPictures";
import { OCR_PAGES_AT_ONCE, needsRecognition, recognizeArea, recognizePage } from "./ocr";
import { frameOf, goesOnAt, pointOn, roundAngle } from "./frames";
import { LEGACY_BANGLA_FONT } from "./ocrLines";
import type { OcrLine } from "./ocrLines";

/**
 * The text inside the pictures of a page (photos, screenshots, scans), so it can be selected,
 * copied and searched like the rest. Text the PDF already holds is left as it is.
 */
export interface PictureText {
  /** In reading order, in points from the bottom left of the page as it is shown. */
  lines: OcrLine[];
  /** The page's own text is in codes that are not its letters: these lines stand in for it. */
  replacesText: boolean;
}

const NOTHING: PictureText = { lines: [], replacesText: false };

/**
 * A picture fewer pixels wide or high than this cannot hold a letter that can be read. When its
 * pixels are not known, its size in points is taken.
 */
const FEWEST_PIXELS = 8;

interface Region {
  box: Box;
  density?: number;
}

const areaOf = ([x1, y1, x2, y2]: Box) => Math.max(0, x2 - x1) * Math.max(0, y2 - y1);

const touching = (a: Box, b: Box) =>
  Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > -2 &&
  Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > -2;

const middleIn = (line: Box, area: Box) => {
  const x = (line[0] + line[2]) / 2;
  const y = (line[1] + line[3]) / 2;
  return x >= area[0] && x <= area[2] && y >= area[1] && y <= area[3];
};

/** Pictures of a page, with the strips and tiles many scans are made of put together. */
export function pictureRegions(
  pictures: Array<{
    x: number;
    y: number;
    width: number;
    height: number;
    pixels?: [number, number];
  }>,
  page: { width: number; height: number },
): Region[] {
  let regions: Region[] = [];
  for (const picture of pictures) {
    const box: Box = [
      Math.max(0, picture.x),
      Math.max(0, picture.y),
      Math.min(page.width, picture.x + picture.width),
      Math.min(page.height, picture.y + picture.height),
    ];
    if (box[2] <= box[0] || box[3] <= box[1]) continue;
    let region: Region = {
      box,
      density:
        picture.pixels &&
        Math.sqrt((picture.pixels[0] * picture.pixels[1]) / (picture.width * picture.height)),
    };
    for (;;) {
      const near = regions.find((other) => touching(other.box, region.box));
      if (!near) break;
      regions = regions.filter((other) => other !== near);
      const larger = areaOf(near.box) > areaOf(region.box) ? near : region;
      region = {
        box: [
          Math.min(near.box[0], region.box[0]),
          Math.min(near.box[1], region.box[1]),
          Math.max(near.box[2], region.box[2]),
          Math.max(near.box[3], region.box[3]),
        ],
        density: larger.density,
      };
    }
    regions.push(region);
  }
  return regions
    .filter(({ box, density = 1 }) => {
      const scale = Math.max(1, density);
      return (
        (box[2] - box[0]) * scale >= FEWEST_PIXELS && (box[3] - box[1]) * scale >= FEWEST_PIXELS
      );
    })
    .sort((a, b) => areaOf(b.box) - areaOf(a.box));
}

/** This many letters drawn invisibly tell that a program has read a page's pictures before. */
const READ_BEFORE = 20;
/** A picture with this many letters of text on it was read then. */
const READ_BEFORE_IN = 3;

/** Letters drawn invisibly. */
function hiddenLetters(fnArray: number[], argsArray: unknown[][]): number {
  const { OPS } = pdfjsLib;
  let hidden = false;
  let count = 0;
  const stack: boolean[] = [];
  fnArray.forEach((fn, index) => {
    const args = argsArray[index] ?? [];
    if (fn === OPS.save) stack.push(hidden);
    else if (fn === OPS.restore) hidden = stack.pop() ?? hidden;
    else if (fn === OPS.setTextRenderingMode) hidden = args[0] === 3;
    else if (hidden && fn === OPS.showText) count += (args[0] as unknown[]).length;
  });
  return count;
}

/**
 * The lines without the words that the PDF holds as text anyway. Text that `hiddenAt` says lies
 * hidden under the picture in a place does not count there: the picture's words are its own.
 */
export function withoutRealText(
  lines: OcrLine[],
  real: Box[],
  hiddenAt: (box: Box) => boolean = () => false,
): OcrLine[] {
  if (real.length === 0) return lines;
  return lines.flatMap((line) => {
    const isOwn = ({ box }: { box: Box }) => {
      const covered = real.reduce((sum, other) => {
        const over = areaOf([
          Math.max(box[0], other[0]),
          Math.max(box[1], other[1]),
          Math.min(box[2], other[2]),
          Math.min(box[3], other[3]),
        ]);
        if (over === 0) return sum;
        const below: Box = [
          Math.max(box[0], other[0]),
          other[1],
          Math.min(box[2], other[2]),
          other[3],
        ];
        return hiddenAt(below) ? sum : sum + over;
      }, 0);
      return covered < areaOf(box) * 0.35;
    };
    const words = line.words.filter(isOwn);
    if (words.length === 0) return [];
    return words.length === line.words.length
      ? [line]
      : [
          {
            ...line,
            words,
            text: words.map((word) => word.text).join(" "),
            ...(line.frame && {
              frame: {
                ...line.frame,
                spans: line.frame.spans.filter((_, at) => isOwn(line.words[at])),
              },
            }),
          },
        ];
  });
}

async function read(page: PDFPageProxy): Promise<PictureText> {
  const operators = await page.getOperatorList();
  const argsArray = operators.argsArray as unknown[][];
  const view = page.getViewport({ scale: 1 });
  const base = shownMatrix(view.transform, view.height);
  const regions = pictureRegions(imageBoxes(operators.fnArray, argsArray, base, true), view);

  const content = await page.getTextContent();
  // Text under a picture put over it is not the picture's text: the picture's own is read.
  const hidden = await hiddenText(page, operators.fnArray, argsArray, page.view as Box);
  /** Whether the page's text in a place, as the reading sees the page, is under a picture. */
  const hiddenAt = (box: Box) => {
    const [a, b, c, d, e, f] = base;
    const det = a * d - b * c;
    if (Math.abs(det) < 1e-9) return false;
    const corners = [
      [box[0], box[1]],
      [box[2], box[3]],
    ].map(([x, y]) => [(d * (x - e) - c * (y - f)) / det, (-b * (x - e) + a * (y - f)) / det]);
    const [[x1, y1], [x2, y2]] = corners;
    return hidden([Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)]);
  };
  const fontNames = new Set<string>();
  const real: Box[] = [];
  /** Where the text is, with how many letters, to tell the pictures that were read before. */
  const written: Array<{ box: Box; letters: number }> = [];
  let text = "";
  for (const item of content.items) {
    if (!("str" in item) || !item.str.trim()) continue;
    const [a, b, c, d, e, f] = item.transform as Matrix;
    const upright = Math.abs(b) < 0.01 && Math.abs(c) < 0.01 && a > 0 && d > 0;
    if (upright && hidden([e, f - d * 0.28, e + item.width, f + d * 0.95])) continue;
    text += item.str;
    if (page.commonObjs.has(item.fontName)) {
      const { name } = page.commonObjs.get(item.fontName) as { name?: string };
      if (name) fontNames.add(name);
    }
    const m = multiply(base, item.transform as Matrix);
    const along = Math.hypot(m[0], m[1]) || 1;
    const corners = [
      apply(m, 0, -0.25),
      apply(m, item.width / along, -0.25),
      apply(m, 0, 0.9),
      apply(m, item.width / along, 0.9),
    ];
    const xs = corners.map(([x]) => x);
    const ys = corners.map(([, y]) => y);
    const box: Box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    real.push(box);
    written.push({ box, letters: item.str.trim().length });
  }
  const names = [...fontNames];
  // A program read this page before and wrote what it found as hidden text. The pictures with
  // that text on them are left as they are; pictures added since are still read.
  const readBefore =
    names.some((name) => READ_TEXT_FONT.test(name)) ||
    hiddenLetters(operators.fnArray, argsArray) >= READ_BEFORE;
  const isNew = ({ box }: Region) =>
    written.reduce((sum, item) => sum + (middleIn(item.box, box) ? item.letters : 0), 0) <
    READ_BEFORE_IN;

  if (!readBefore && (await needsRecognition(page, text, names))) {
    const { lines } = await recognizePage(page);
    const unknown = /[\ue000-\uf8ff\ufffd]/.test(text);
    const replacesText =
      lines.length > 0 && (unknown || names.some((name) => LEGACY_BANGLA_FONT.test(name)));
    return { lines: replacesText ? lines : withoutRealText(lines, real, hiddenAt), replacesText };
  }
  const unread = readBefore ? regions.filter(isNew) : regions;
  if (unread.length === 0) return NOTHING;
  const found: OcrLine[] = [];
  // From the top of the page down.
  for (const region of [...unread].sort((a, b) => b.box[3] - a.box[3])) {
    found.push(...(await recognizeArea(page, region)).lines);
  }
  return { lines: withoutRealText(found, real, hiddenAt), replacesText: false };
}

const finished = new WeakMap<PDFPageProxy, PictureText>();
const reading = new WeakMap<PDFPageProxy, Promise<PictureText>>();

/** Pages waiting to be read; the one asked for last is read first, as it is the one in view. */
const waiting: Array<() => void> = [];
let active = 0;

/** What was read from a page's pictures, when that is done already. */
export const pictureTextOf = (page: PDFPageProxy) => finished.get(page);

/** Told when more of a page's pictures was read, after the page was read. */
const listeners = new Set<(page: PDFPageProxy) => void>();
export function onPictureTextChange(listener: (page: PDFPageProxy) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Pixels per point of the finest picture in a part of a page, so it is read as finely. */
async function densityIn(page: PDFPageProxy, area: Box): Promise<number | undefined> {
  const operators = await page.getOperatorList();
  const view = page.getViewport({ scale: 1 });
  const base = shownMatrix(view.transform, view.height);
  const pictures = imageBoxes(operators.fnArray, operators.argsArray as unknown[][], base, true);
  const finest = pictures
    .filter(({ x, y, width, height }) => middleIn([x, y, x + width, y + height], area))
    .reduce((most, { pixels, width, height }) => {
      return pixels ? Math.max(most, Math.sqrt((pixels[0] * pixels[1]) / (width * height))) : most;
    }, 0);
  return finest > 0 ? finest : undefined;
}

/**
 * Read one picture of a page now, also one that is left out when the page is read: a small one,
 * one of many, or one on a page that a program has read before. `box` is in the page's own
 * units, on a page that is not turned. Its lines take the place of what was read there before.
 */
export async function readPictureAt(page: PDFPageProxy, box: Box): Promise<PictureText> {
  const [x0, y0] = page.view;
  const area: Box = [box[0] - x0, box[1] - y0, box[2] - x0, box[3] - y0];
  const [known, read] = await Promise.all([
    readPictureText(page).then((text) => text ?? NOTHING),
    densityIn(page, area).then((density) => recognizeArea(page, { box: area, density })),
  ]);
  const lines = [...known.lines.filter((line) => !middleIn(line.box, area)), ...read.lines].sort(
    (a, b) => b.box[3] - a.box[3] || a.box[0] - b.box[0],
  );
  const result: PictureText = { lines, replacesText: known.replacesText };
  finished.set(page, result);
  for (const listener of listeners) listener(page);
  return result;
}

/**
 * Read the pictures of a page. Gives null when `signal` says the page is no longer wanted before
 * its turn came.
 */
export async function readPictureText(
  page: PDFPageProxy,
  signal?: AbortSignal,
): Promise<PictureText | null> {
  const known = finished.get(page);
  if (known) return known;
  // Asked for again while it is being read: it takes no place of its own.
  const already = reading.get(page);
  if (already) return already;
  if (active >= OCR_PAGES_AT_ONCE) await new Promise<void>((resolve) => waiting.push(resolve));
  else active += 1;
  try {
    if (signal?.aborted) return null;
    let running = reading.get(page);
    if (!running) {
      running = read(page).finally(() => reading.delete(page));
      reading.set(page, running);
    }
    const result = await running;
    finished.set(page, result);
    return result;
  } finally {
    // The place goes straight to the next page.
    const next = waiting.pop();
    if (next) next();
    else active -= 1;
  }
}

/** The words of recognised lines in the page's own units, for writing them into the PDF. */
export function placeWords(page: PDFPageProxy, lines: OcrLine[]): PlacedWord[] {
  const view = page.getViewport({ scale: 1 });
  return lines.flatMap((line, row) => {
    const frame = frameOf(line);
    const { size } = frame;
    const beside = goesOnAt(line, lines[row + 1]);
    return line.words.map((word, index) => {
      const [from, to] = frame.spans[index];
      // The foot of the letters of the blank font is a fifth above the bottom of its line.
      const start = pointOn(frame, from, size * 0.2);
      const [x, y] = view.convertToPdfPoint(start.x, view.height - start.y) as [number, number];
      const next = frame.spans[index + 1]?.[0] ?? beside;
      // Words that touch still get a space between them.
      const room = next === undefined ? Infinity : next - from;
      const width = Math.min(to - from, Math.max(room - size * 0.12, room * 0.8));
      return {
        text: word.text,
        x,
        y,
        width,
        size,
        angle: roundAngle(page.rotate + frame.angle),
        ...(next !== undefined && { gap: Math.max(0.01, room - width) }),
      };
    });
  });
}

/** The words of recognised lines as text items for the search (see `buildPageIndex`). */
export function pictureSearchItems(page: PDFPageProxy, lines: OcrLine[]): SearchTextItem[] {
  const view = page.getViewport({ scale: 1 });
  return lines.flatMap((line) =>
    line.words.map((word, index) => {
      const last = index === line.words.length - 1;
      const [x1, y1] = view.convertToPdfPoint(word.box[0], view.height - line.box[1]);
      const [x2, y2] = view.convertToPdfPoint(word.box[2], view.height - line.box[3]);
      const size = line.box[3] - line.box[1];
      return {
        str: last ? word.text : `${word.text} `,
        transform: [size, 0, 0, size, Math.min(x1, x2), Math.min(y1, y2)],
        width: word.box[2] - word.box[0],
        height: size,
        hasEOL: last,
        box: [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)] as Box,
      };
    }),
  );
}
