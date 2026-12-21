import { BENGALI } from "../scripts";
import type { Pixels } from "../pageColors";
import { readLatin } from "./latin";
import type { RecognizedBlock } from "./ocrLines";
import { heightOf, onPage, piecesOf, sheetOf, spotsOf, widthOf } from "./pieces";
import type { Piece } from "./pieces";
import type { Slanted } from "./slants";
import { isInside, turnPicture, turnPiece } from "./turns";
import type { Turn } from "./turns";

/**
 * Which way pieces of text run. Letters read the wrong way round make no sense to an engine: it is
 * about 20% sure of them, and nearly always over 80% of the same letters read the right way.
 */

/** Text read this way must be this sure, and this much surer than the other way round. */
const SURE = 60;
const SURER = 30;
/** Fewer letters than this look like letters both ways: "NO" and "ON", "SOS". */
const FEWEST = 3;
/** So many pieces are read to find out how a page runs; the others run as these do. */
const SAMPLE = 14;
/** Pieces first tried as Bangla. */
const FIRST = 3;

/** Letters this tall, in pixels, are read well; larger ones only take longer to try. */
const TALL_ENOUGH = 56;

/** Reads pieces below each other on a sheet with the engine that knows Bangla. */
export type SheetReader = (sheet: Pixels) => Promise<RecognizedBlock[]>;

export interface TurnedPiece {
  piece: Piece;
  turn: Turn;
}

interface Score {
  sure: number;
  letters: number;
}

const NOTHING: Score = { sure: 0, letters: 0 };

/** A picture so many times smaller. */
function shrunk(picture: Pixels, times: number): Pixels {
  if (times === 1) return picture;
  const [width, height] = [picture.width, picture.height].map((side) => Math.floor(side / times));
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sum = 0;
      for (let row = 0; row < times; row += 1) {
        const from = ((y * times + row) * picture.width + x * times) * 4;
        for (let at = 0; at < times; at += 1) sum += picture.data[from + at * 4];
      }
      const to = (y * width + x) * 4;
      data[to] = data[to + 1] = data[to + 2] = sum / (times * times);
    }
  }
  return { data, width, height };
}

/** What was read from a picture that `shrunk` made, where it was before. */
const grownBlocks = (blocks: RecognizedBlock[], times: number): RecognizedBlock[] =>
  times === 1
    ? blocks
    : blocks.map((block) => ({
        ...block,
        paragraphs: block.paragraphs.map((paragraph) => ({
          ...paragraph,
          lines: paragraph.lines.map((line) => ({
            ...line,
            words: line.words.map((word) => ({
              ...word,
              bbox: {
                x0: word.bbox.x0 * times,
                y0: word.bbox.y0 * times,
                x1: word.bbox.x1 * times,
                y1: word.bbox.y1 * times,
              },
            })),
          })),
        })),
      }));

/** How sure the words of some blocks are, for each piece they were read from. */
function scoresOf(blocks: RecognizedBlock[], pieces: Piece[], bangla = false): Score[] {
  const words = blocks.flatMap(({ paragraphs }) =>
    paragraphs.flatMap(({ lines }) => lines.flatMap((line) => line.words)),
  );
  return pieces.map((piece) => {
    const own = words.filter(({ bbox }) => isInside(bbox, piece));
    const letters = own.reduce((sum, { text }) => sum + text.length, 0);
    const known = own.reduce((sum, { text }) => sum + (BENGALI.test(text) ? text.length : 0), 0);
    if (letters === 0 || (bangla && known * 2 < letters)) return NOTHING;
    const sure = own.reduce((sum, word) => sum + word.confidence * word.text.length, 0) / letters;
    return { sure, letters };
  });
}

const isBetter = (one: Score, other: Score) =>
  one.letters >= FEWEST && one.sure >= SURE && one.sure >= other.sure + SURER;

/**
 * The pieces that run one of two ways, of those that may: `null` is level. What makes sense
 * neither way is left out, as are pieces that read well the level way.
 */
export async function turnsOf(
  pixels: Pixels,
  pieces: Piece[],
  ways: [Turn | null, Turn],
  readSheet?: SheetReader,
): Promise<Array<{ piece: Piece; turn: Turn | null }>> {
  if (pieces.length === 0) return [];
  const pictures = ways.map((turn) => (turn ? turnPicture(pixels, turn) : pixels));
  const placed = (some: Piece[], way: number) => {
    const turn = ways[way];
    return turn ? some.map((piece) => turnPiece(piece, turn, pixels)) : some;
  };
  const decide = async (
    some: Piece[],
    read: (picture: Pixels, places: Piece[]) => Promise<Score[]>,
  ) => {
    const scores: Score[][] = [];
    for (const way of [0, 1]) scores.push(await read(pictures[way], placed(some, way)));
    return some.map((piece, at) => {
      const [one, two] = [scores[0][at], scores[1][at]];
      const way = isBetter(one, two) ? 0 : isBetter(two, one) ? 1 : -1;
      return { piece, way };
    });
  };
  const byLength = [...pieces].sort((a, b) => longest(b) - longest(a));
  const [sample, rest] = [byLength.slice(0, SAMPLE), byLength.slice(SAMPLE)];
  const latin = async (picture: Pixels, places: Piece[]) =>
    scoresOf((await readLatin(picture, places)) ?? [], places);
  const bangla = async (picture: Pixels, places: Piece[]) => {
    if (places.length === 0) return [];
    const { picture: sheet, rows } = sheetOf(picture, places);
    const times = Math.max(1, Math.floor(Math.min(...places.map(heightOf)) / TALL_ENOUGH + 0.3));
    const blocks = grownBlocks(await readSheet!(shrunk(sheet, times)), times);
    return scoresOf(onPage(blocks, rows), places, true);
  };
  const resolve = async (some: Piece[]) => {
    const found = await decide(some, latin);
    const open = found.filter(({ way }) => way < 0).map(({ piece }) => piece);
    if (!readSheet || open.length === 0) return found;
    // Reading the grain of a photo as Bangla is slow, so a few pieces show whether it is worth it.
    const tried = await decide(open.slice(0, FIRST), bangla);
    const isBangla = tried.some(({ way }) => way >= 0);
    const others = isBangla ? await decide(open.slice(FIRST), bangla) : [];
    return [...found.filter(({ way }) => way >= 0), ...tried, ...others];
  };
  const found = await resolve(sample);
  const votes = [0, 1].map((way) => found.filter((entry) => entry.way === way).length);
  const main = votes[1] > votes[0] ? 1 : 0;
  // A page that runs one way: the rest of it needs no trying.
  const isClear = votes[main] >= sample.length * 0.7 && votes[1 - main] === 0;
  if (isClear) found.push(...rest.map((piece) => ({ piece, way: main })));
  // Where the longest make no sense either way, the rest is mostly the grain of a photo.
  else if (rest.length > 0) {
    const more = votes[0] + votes[1] > 0 ? SAMPLE * 4 : SAMPLE;
    found.push(...(await decide(rest.slice(0, more), latin)));
  }
  return found.filter(({ way }) => way >= 0).map(({ piece, way }) => ({ piece, turn: ways[way] }));
}

/** Pieces tried before giving up on a picture that has none. */
const FIRST_ROWS = 8;

/**
 * Rows of letters that are text at a slant, with the way they run: they read well turned level,
 * and not as they stand on the page.
 */
export async function slantedText(
  rows: Slanted[],
  readSheet?: SheetReader,
  /** Whether text that reads well as it stands counts too. */
  anyWay = false,
): Promise<Array<{ row: Slanted; upsideDown: boolean }>> {
  const found: Array<{ row: Slanted; upsideDown: boolean }> = [];
  const whole = ({ width, height }: Pixels): Piece => ({ x0: 0, y0: 0, x1: width, y1: height });
  const inked = (picture: Pixels) => piecesOf(picture).sort((a, b) => longest(b) - longest(a));
  for (const [at, row] of rows.entries()) {
    if (at >= FIRST_ROWS && found.length === 0) break;
    const [piece] = inked(row.picture);
    if (!piece) continue;
    const flipped = turnPicture(row.picture, 180);
    const scores = async (read: (picture: Pixels, piece: Piece) => Promise<Score>) => [
      await read(row.picture, piece),
      await read(flipped, turnPiece(piece, 180, row.picture)),
      await read(row.asItIs, inked(row.asItIs)[0] ?? whole(row.asItIs)),
    ];
    const pick = ([one, two, asItIs]: Score[]) => {
      // A few letters that look alike either way tell nothing.
      const most = Math.max(one.letters, two.letters);
      const isClear = Math.max(one.sure, two.sure) >= 90;
      const isAsMuch = asItIs.letters >= most * (isClear ? 1 : 0.7);
      const own = !anyWay && isAsMuch ? asItIs : NOTHING;
      if (isBetter(one, two) && one.sure > own.sure + SURER / 2) return 0;
      return isBetter(two, one) && two.sure > own.sure + SURER / 2 ? 1 : -1;
    };
    let way = pick(
      await scores(
        async (picture, one) => scoresOf((await readLatin(picture, [one])) ?? [], [one])[0],
      ),
    );
    if (way < 0 && readSheet && at < FIRST) {
      way = pick(
        await scores(async (picture) => {
          const all = whole(picture);
          const { picture: sheet, rows: places } = sheetOf(picture, [all]);
          return scoresOf(onPage(await readSheet(sheet), places), [all], true)[0];
        }),
      );
    }
    if (way >= 0) found.push({ row, upsideDown: way === 1 });
  }
  return found;
}

const longest = (piece: Piece) => Math.max(heightOf(piece), widthOf(piece));

/** Letters side by side on a sheet, at this share of their height from each other. */
const APART = 0.2;

/**
 * A word whose upright letters stand below each other, as on a sign. `piece` is the column they
 * stand in. Only words that `isKnown` has count: the letters A to D may be answers to choose from.
 */
export async function stackedWord(
  pixels: Pixels,
  piece: Piece,
  isKnown: (word: string) => Promise<boolean>,
): Promise<{ text: string; confidence: number; size: number } | null> {
  const [wide, high] = [widthOf(piece), heightOf(piece)];
  const column = {
    data: new Uint8ClampedArray(wide * high * 4).fill(255),
    width: wide,
    height: high,
  };
  for (let y = 0; y < high; y += 1) {
    const from = ((piece.y0 + y) * pixels.width + piece.x0) * 4;
    for (let at = 0; at < wide * 4; at += 1)
      column.data[y * wide * 4 + at] = pixels.data[from + at];
  }
  const letters = spotsOf(column)
    .filter((spot) => heightOf(spot) > wide * 0.3)
    .sort((a, b) => a.y0 - b.y0);
  if (letters.length < FEWEST || letters.length > 14) return null;
  const heights = letters.map(heightOf).sort((a, b) => a - b);
  const size = heights[heights.length >> 1];
  // Capitals, one below the other, equally tall.
  if (heights[0] < size * 0.75 || heights[heights.length - 1] > size * 1.3) return null;
  if (letters.some(({ y0 }, at) => at > 0 && y0 < letters[at - 1].y1)) return null;
  const gap = Math.round(size * APART);
  const width = letters.reduce((sum, spot) => sum + widthOf(spot) + gap, gap);
  const height = heights[heights.length - 1] + gap * 2;
  const row = { data: new Uint8ClampedArray(width * height * 4).fill(255), width, height };
  let left = gap;
  for (const spot of letters) {
    for (let y = 0; y < heightOf(spot); y += 1) {
      const from = ((spot.y0 + y) * wide + spot.x0) * 4;
      const to = ((gap + y) * width + left) * 4;
      for (let at = 0; at < widthOf(spot) * 4; at += 1) row.data[to + at] = column.data[from + at];
    }
    left += widthOf(spot) + gap;
  }
  const place = { x0: gap, y0: gap, x1: width - gap, y1: height - gap };
  const words = (await readLatin(row, [place]))?.[0]?.paragraphs[0].lines[0].words ?? [];
  const text = words
    .map((word) => word.text)
    .join("")
    .replace(/0/g, "O")
    .replace(/1/g, "I");
  if (text.length !== letters.length || !/^\p{Lu}+$/u.test(text)) return null;
  const confidence = Math.min(...words.map((word) => word.confidence));
  return confidence >= SURE && (await isKnown(text)) ? { text, confidence, size } : null;
}
