import type { ImageLike, Worker as Recognizer } from "tesseract.js";
import simdCore from "tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url";
import plainCore from "tesseract.js-core/tesseract-core-lstm.wasm.js?url";
import workerPath from "tesseract.js/dist/worker.min.js?url";
import type { Box } from "../annotations";
import { turnLines } from "./frames";
import { readLatin } from "./latin";
import { keepReading, keptReading } from "./kept";
import { greyPicture } from "./pictureFile";
import { cutOut, mostlySideways, pictureKey, prepare } from "./prepare";
import type { Part, Picture, Prepared } from "./prepare";
import type { PrepareAnswer, PrepareRequest } from "./prepareWorker";
import { dictionary } from "../dictionary/entries";
import { isKnownWord } from "../dictionary/lookup";
import { IDENTITY, imageBoxes } from "../convert/pageShapes";
import { sampleTextColors } from "../pageColors";
import { pdfjsLib } from "../pdfjs";
import { BENGALI } from "../scripts";
import type { PDFPageProxy } from "../pdfjs";
import {
  banglaShare,
  disputedWords,
  inReadingOrder,
  hasSureBangla,
  hasWords,
  isSure,
  linesFromBlocks,
  mergeReadings,
  mostlyDrawnText,
  pageConfidence,
  tidyLines,
  withoutNoise,
  withoutStrayBangla,
  worthLookingCloser,
} from "./ocrLines";
import type { OcrLine, PageDrawing, RecognizedBlock } from "./ocrLines";
import { onPage, sheetOf, standSideBySide } from "./pieces";
import type { Piece } from "./pieces";
import { slantedText, stackedWord, turnsOf } from "./turnedText";
import type { SheetReader, TurnedPiece } from "./turnedText";
import type { Slanted } from "./slants";
import { isInside, turnBack } from "./turns";
import type { Turn } from "./turns";
import { correctSpelling } from "./spelling";
import { withLatinFixes, withListsInOrder } from "./latinFixes";

/**
 * Reading pages whose letters are only shapes: scans, and PDFs from design programs that turned
 * the text into outlines (common for Bangla books). Everything runs on this computer, with the
 * recognition engine and its Bangla and English data that come with the app.
 */

export interface RecognizedPage {
  lines: OcrLine[];
  /** Pictures on the page, where no text was found. */
  pictures: Box[];
}

/** Sharp enough for small print, small enough to stay quick. */
const DPI = 250;
/** Side of the largest picture given to the recognition engine, in pixels. */
const MAX_SIDE = 4200;
/** Small print in very fine pictures is read at up to this. */
const MAX_DPI = 450;

/** Whether the engine's faster version runs here: a tiny program with one SIMD instruction. */
const hasSimd = () => {
  try {
    return WebAssembly.validate(
      new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0,
        253, 15, 253, 98, 11,
      ]),
    );
  } catch {
    return false;
  }
};

const absolute = (path: string) => new URL(path, document.baseURI).href;

/**
 * Bangla is read twice, with the data of its script ("Bengali", which knows Latin letters too) and
 * with that of the language. They get different letters wrong, so each corrects the other.
 */
type Languages = "ben" | "ben+eng" | "Bengali" | "eng";

/** Columns and paragraphs, words anywhere (posters, labels), or one line below the other. */
type Layout = "page" | "scattered" | "list";

interface Engine {
  recognizer: Recognizer;
  languages: Languages;
  layout: Layout;
}

async function setUp(recognizer: Recognizer, layout: Layout) {
  const { PSM } = (await import("tesseract.js")).default;
  await recognizer.setParameters({
    tessedit_pageseg_mode: { page: PSM.AUTO, scattered: PSM.SPARSE_TEXT, list: PSM.SINGLE_BLOCK }[
      layout
    ],
    user_defined_dpi: String(DPI),
    // The line along the top of Bangla letters looks like noise to these filters, which would
    // drop whole lines of text.
    ...({ textord_noise_rejrows: "0", textord_noise_rejwords: "0" } as object),
  });
}

async function createEngine(): Promise<Engine> {
  const { createWorker, OEM } = (await import("tesseract.js")).default;
  const recognizer = await createWorker("ben+eng", OEM.LSTM_ONLY, {
    workerPath: absolute(workerPath),
    corePath: absolute(hasSimd() ? simdCore : plainCore),
    langPath: absolute("ocr"),
    workerBlobURL: false,
    cacheMethod: "none",
    gzip: false,
    // Failures reach the caller through the promises.
    errorHandler: () => undefined,
  });
  await setUp(recognizer, "page");
  return { recognizer, languages: "ben+eng", layout: "page" };
}

async function speak(engine: Engine, languages: Languages, layout: Layout): Promise<Recognizer> {
  if (engine.languages !== languages || engine.layout !== layout) {
    if (engine.languages !== languages) await engine.recognizer.reinitialize(languages);
    await setUp(engine.recognizer, layout);
    engine.languages = languages;
    engine.layout = layout;
  }
  return engine.recognizer;
}

/** Engines at work. Each takes about 150 MB, so there are few, and they stop when idle. */
const LIMIT = Math.max(1, Math.min(3, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
const IDLE_MS = 60_000;
const idle: Engine[] = [];
const waiting: Array<() => void> = [];
let active = 0;
let idleTimer: ReturnType<typeof setTimeout> | undefined;

async function withEngine<T>(task: (engine: Engine) => Promise<T>): Promise<T> {
  while (active >= LIMIT) await new Promise<void>((resolve) => waiting.push(resolve));
  active += 1;
  clearTimeout(idleTimer);
  let engine: Engine | undefined;
  try {
    engine = idle.pop() ?? (await createEngine());
    const result = await task(engine);
    idle.push(engine);
    return result;
  } catch (error) {
    void engine?.recognizer.terminate();
    throw error instanceof Error ? error : new Error(String(error));
  } finally {
    active -= 1;
    waiting.shift()?.();
    if (active === 0) {
      idleTimer = setTimeout(() => {
        for (const { recognizer } of idle.splice(0)) void recognizer.terminate();
      }, IDLE_MS);
    }
  }
}

/** How many pages can be read at the same time. */
export const OCR_PAGES_AT_ONCE = LIMIT;

/** What the last pages were best read with. */
let usual: Languages = "Bengali";

/** A part of a page as it is shown, in points from its bottom left corner. */
export interface Area {
  box: Box;
  /** Pixels per point of the pictures in it, when they are finer than usual. */
  density?: number;
}

/**
 * Results by what was on the picture that was read, so a page that comes back (after an edit, a
 * turn or a new search) is not read again.
 */
const results = new Map<string, RecognizedPage>();
const RESULTS_KEPT = 400;
/** Words looked up for one picture; noise can give thousands. */
const MOST_DISPUTED = 300;

/** Two readings as one; where they disagree, words that the dictionary knows win. */
async function merge(first: OcrLine[], second: OcrLine[], numbers?: boolean): Promise<OcrLine[]> {
  const known = new Set<string>();
  for (const text of disputedWords(first, second).slice(0, MOST_DISPUTED)) {
    try {
      if (await isKnownWord(dictionary, text)) known.add(text);
    } catch {
      // Without the dictionary, how sure the engine is decides.
      break;
    }
  }
  return mergeReadings(first, second, known, numbers);
}

/**
 * Where Latin letters and digits were read between Bangla words, as pieces of the picture: runs
 * of such words on a line.
 */
function latinPieces(lines: OcrLine[], scale: number, height: number): Piece[] {
  const isLatin = ({ text }: { text: string }) => !BENGALI.test(text) && /[A-Za-z0-9]/.test(text);
  return lines.flatMap(({ words }) =>
    words
      .reduce<Array<typeof words>>((runs, word, index) => {
        if (!isLatin(word)) return runs;
        if (index > 0 && isLatin(words[index - 1])) runs[runs.length - 1].push(word);
        else runs.push([word]);
        return runs;
      }, [])
      .map((run) => ({
        x0: Math.floor(Math.min(...run.map(({ box }) => box[0])) * scale),
        y0: Math.floor((height - Math.max(...run.map(({ box }) => box[3]))) * scale),
        x1: Math.ceil(Math.max(...run.map(({ box }) => box[2])) * scale),
        y1: Math.ceil((height - Math.min(...run.map(({ box }) => box[1]))) * scale),
      })),
  );
}

/** Workers that make pictures ready; without them (or when they fail) the work is done here. */
const preparers: Worker[] = [];
let preparing = 0;
let asked = 0;
let noPreparers = typeof Worker === "undefined";
const answers = new Map<number, (answer: PrepareAnswer) => void>();

function preparer(): Worker | undefined {
  if (noPreparers) return undefined;
  preparing = (preparing + 1) % LIMIT;
  if (!preparers[preparing]) {
    try {
      const worker = new Worker(new URL("./prepareWorker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = ({ data }: MessageEvent<PrepareAnswer>) => {
        answers.get(data.id)?.(data);
        answers.delete(data.id);
      };
      worker.onerror = () => {
        noPreparers = true;
        for (const done of answers.values()) done({ id: -1, error: "stopped" });
        answers.clear();
      };
      preparers[preparing] = worker;
    } catch {
      noPreparers = true;
      return undefined;
    }
  }
  return preparers[preparing];
}

/** Ask a preparing worker; nothing when there is none or it failed. */
async function askPreparer(request: Omit<PrepareRequest, "id">): Promise<PrepareAnswer | null> {
  const worker = preparer();
  if (!worker) return null;
  const id = (asked += 1);
  const answer = await new Promise<PrepareAnswer>((resolve) => {
    answers.set(id, resolve);
    worker.postMessage({ ...request, id } satisfies PrepareRequest, [request.picture.data.buffer]);
  });
  return "error" in answer ? null : answer;
}

/** The key of a rendered page's picture. The page keeps its own pixels. */
async function keyOf({ data, width, height }: ImageData): Promise<string> {
  const picture = { data: new Uint8ClampedArray(data), width, height };
  const answer = await askPreparer({ picture });
  return answer && "key" in answer ? answer.key : pictureKey(picture);
}

/** A rendered page made ready to be read, away from the page when possible. */
async function preparePicture({ data, width, height }: Picture, key: string): Promise<Prepared> {
  const answer = await askPreparer({
    picture: { data: new Uint8ClampedArray(data), width, height },
    key,
  });
  if (answer && "prepared" in answer) return answer.prepared;
  return prepare({ data: new Uint8ClampedArray(data), width, height }, key);
}

/** Part of a picture made ready to be read, away from the page when possible. */
async function preparePart({ data, width, height }: Picture, part: Part): Promise<Prepared> {
  const answer = await askPreparer({
    picture: { data: new Uint8ClampedArray(data), width, height },
    part,
  });
  if (answer && "prepared" in answer) return answer.prepared;
  return cutOut({ data, width, height }, part);
}

async function blocksOf(
  engine: Engine,
  picture: Uint8Array,
  languages: Languages,
  layout: Layout,
): Promise<RecognizedBlock[]> {
  const recognizer = await speak(engine, languages, layout);
  const { data } = await recognizer.recognize(
    // The engine also takes the bytes of a picture file, which its types leave out.
    picture as unknown as ImageLike,
    {},
    { blocks: true, text: false },
  );
  return data.blocks ?? [];
}

const sheetReader =
  (engine: Engine): SheetReader =>
  (sheet) =>
    blocksOf(engine, greyPicture(sheet), "Bengali", "list");

/** Lines this sure run the way they were read. */
const RIGHT_WAY = 88;

/** Whether lines make so little sense that they may be upside down. */
const isDoubtful = (lines: OcrLine[]) => lines.length === 0 || pageConfidence(lines) < 75;

/** Text at a slant, where it stands on the page, with the letters that were read. */
async function readSlanted(
  engine: Engine,
  rows: Slanted[],
  scale: number,
  height: number,
  readSheet: SheetReader,
  /** Whether level text counts too, as in a watermark. */
  anyWay = false,
): Promise<{ lines: OcrLine[]; spots: Piece[] }> {
  const lines: OcrLine[] = [];
  const spots: Piece[] = [];
  for (const { row, upsideDown } of await slantedText(rows, readSheet, anyWay)) {
    const { picture, degrees, x, y } = row;
    const all = [{ x0: 0, y0: 0, x1: picture.width, y1: picture.height }];
    const turn = upsideDown ? 180 : undefined;
    const part = await preparePart(picture, { places: all, keep: true, turn });
    const middle = { x: picture.width / scale / 2, y: picture.height / scale / 2 };
    const read = await readWell(engine, part, scale, picture.height / scale, false);
    if (read.lines.length === 0) continue;
    const place = { x: x / scale, y: height - y / scale };
    lines.push(...turnLines(read.lines, degrees + (upsideDown ? 180 : 0), middle, place));
    spots.push(...row.spots);
  }
  return { lines, spots };
}

/**
 * Everything on a picture, whichever way it runs. Text that runs up, down or upside down is
 * read on its own, turned level, and is not there when the rest is read: its letters would be
 * taken for other ones.
 */
async function readAllWays(
  engine: Engine,
  prepared: Prepared,
  scale: number,
  height: number,
): Promise<RecognizedPage> {
  if (prepared.behind) {
    // A watermark is read first, and the page then without it.
    const { rows, without } = prepared.behind;
    const { lines } = await readSlanted(engine, rows, scale, height, sheetReader(engine), true);
    if (lines.length > 0) {
      const rest = await preparePicture(without, prepared.key);
      const page = await readAllWays(engine, { ...rest, behind: undefined }, scale, height);
      return { ...page, lines: [...page.lines, ...lines] };
    }
  }
  if (prepared.signs.length > 0) {
    const { signs } = prepared;
    const part = await preparePart(prepared.pixels, { places: signs, keep: true });
    const { lines } = await readWell(engine, part, scale, height, false);
    if (hasWords(lines, SURE_ON_PHOTO)) {
      const rest = await preparePart(prepared.pixels, { places: signs, keep: false });
      const isLeft = (piece: Piece) => !signs.some((sign) => isInside(piece, sign));
      const photo: Prepared = {
        ...rest,
        isGrainy: true,
        sideways: prepared.sideways.filter(isLeft),
        slanted: prepared.slanted.filter(({ spots }) => spots.every(isLeft)),
      };
      const page = await readAllWays(engine, photo, scale, height);
      const middle = { x: prepared.pixels.width / scale / 2, y: height / 2 };
      const level = prepared.lean === 0 ? lines : turnLines(lines, -prepared.lean, middle);
      return { ...page, lines: [...level, ...page.lines] };
    }
  }
  const page = await readLevelPage(engine, prepared, scale, height);
  // The leaves and stones of a photo look like a letter here and there.
  if (prepared.isGrainy) page.lines = page.lines.filter((line) => hasWords([line], SURE_ON_PHOTO));
  if (prepared.lean === 0) return page;
  // It was read level; the page itself leans, and goes down to the right when that is positive.
  const middle = { x: prepared.pixels.width / scale / 2, y: height / 2 };
  return { ...page, lines: turnLines(page.lines, -prepared.lean, middle) };
}

async function readLevelPage(
  engine: Engine,
  prepared: Prepared,
  scale: number,
  height: number,
): Promise<RecognizedPage> {
  const { pixels, sideways } = prepared;
  const size = { width: pixels.width / scale, height };
  const readSheet: SheetReader = (sheet) => blocksOf(engine, greyPicture(sheet), "Bengali", "list");
  const readTurned = async (pieces: TurnedPiece[], whole: boolean) => {
    const lines: OcrLine[] = [];
    for (const turn of new Set(pieces.map((entry) => entry.turn))) {
      const places = pieces.filter((entry) => entry.turn === turn).map(({ piece }) => piece);
      const all = [{ x0: 0, y0: 0, x1: pixels.width, y1: pixels.height }];
      const part = await preparePart(pixels, { places: whole ? all : places, keep: true, turn });
      const tall = (turn === 180 ? pixels.height : pixels.width) / scale;
      const read = await readWell(engine, part, scale, tall, whole);
      lines.push(...turnBack(read.lines, turn, size));
    }
    return lines;
  };

  const { lines: aslant, spots: cut } = await readSlanted(
    engine,
    prepared.slanted,
    scale,
    height,
    readSheet,
  );
  // Words with their letters one below the other, on signs.
  const stacked: OcrLine[] = [];
  const taken: Piece[] = [];
  for (const piece of sideways.slice(0, MOST_STACKED)) {
    const word = await stackedWord(pixels, piece, (text) => isKnownWord(dictionary, text)).catch(
      () => null,
    );
    if (!word) continue;
    taken.push(piece);
    stacked.push(stackedLine(word, piece, scale, height));
  }
  const others = sideways.filter(
    (piece) => !taken.includes(piece) && !cut.some((spot) => isInside(spot, piece)),
  );
  const running = (await turnsOf(pixels, others, [90, 270], readSheet)).filter(isTurned);
  const ways = new Set(running.map(({ turn }) => turn));
  const places = running.map(({ piece }) => piece);
  if (
    ways.size === 1 &&
    taken.length + cut.length === 0 &&
    mostlySideways(prepared.pieces, places)
  ) {
    return { lines: await readTurned(running, true), pictures: [] };
  }
  taken.push(...places, ...cut);
  // A page scanned upside down is told by its longest lines, before it is read in vain.
  const longest = prepared.pieces
    .filter((piece) => !taken.some((place) => isInside(piece, place)))
    .sort((one, two) => two.x1 - two.x0 - (one.x1 - one.x0))
    .slice(0, FIRST_LOOK);
  if (longest.length === FIRST_LOOK) {
    const first = (await turnsOf(pixels, longest, [null, 180])).filter(isTurned);
    if (first.length === FIRST_LOOK) {
      const part = await preparePart(pixels, { places: taken, keep: false, turn: 180 });
      const { lines } = await readWell(engine, part, scale, pixels.height / scale);
      const others = [...stacked, ...aslant, ...(await readTurned(running, false))];
      return { lines: [...turnBack(lines, 180, size), ...others], pictures: [] };
    }
  }
  const level =
    taken.length > 0 ? await preparePart(pixels, { places: taken, keep: false }) : prepared;
  const result = await readWell(engine, level, scale, height);

  // What made little sense may be upside down.
  const onPixels = ({ box: [x1, y1, x2, y2] }: OcrLine): Piece => ({
    x0: x1 * scale,
    y0: (height - y2) * scale,
    x1: x2 * scale,
    y1: (height - y1) * scale,
  });
  const sure = result.lines.filter((line) => line.confidence >= RIGHT_WAY).map(onPixels);
  const doubtful = level.pieces.filter(
    (piece) =>
      piece.x1 - piece.x0 > (piece.y1 - piece.y0) * 2 &&
      !sure.some((line) => isInside(line, piece) || isInside(piece, line)),
  );
  const flipped = (
    await turnsOf(
      pixels,
      doubtful,
      [null, 180],
      isDoubtful(result.lines) && doubtful.length > 1 ? readSheet : undefined,
    )
  ).filter(isTurned);
  if (flipped.length > 0) {
    const places = flipped.map(({ piece }) => piece);
    // Nothing reads well as it stands, and most of it does upside down.
    const lettersOf = (lines: OcrLine[]) => lines.reduce((sum, { text }) => sum + text.length, 0);
    const read = result.lines.filter((line) => line.confidence >= RIGHT_WAY);
    const isWhole =
      lettersOf(read) * 6 < lettersOf(result.lines) + 1 &&
      flipped.length * 2 >= level.pieces.length;
    if (isWhole || mostlySideways(level.pieces, places)) {
      result.lines = await readTurned(flipped, true);
    } else {
      const rest = await preparePart(level.pixels, { places, keep: false });
      result.lines = (await readWell(engine, rest, scale, height)).lines;
      result.lines.push(...(await readTurned(flipped, false)));
    }
  }
  result.lines.push(...stacked, ...aslant, ...(await readTurned(running, false)));
  return result;
}

const isTurned = (entry: { piece: Piece; turn: Turn | null }): entry is TurnedPiece =>
  entry.turn !== null;

/** Lines that tell whether a page is upside down. */
const FIRST_LOOK = 3;
/** Columns of letters looked at on one picture. */
const MOST_STACKED = 20;

function stackedLine(
  { text, confidence, size }: { text: string; confidence: number; size: number },
  { x0, y0, x1, y1 }: Piece,
  scale: number,
  height: number,
): OcrLine {
  const box: Box = [x0 / scale, height - y1 / scale, x1 / scale, height - y0 / scale];
  return {
    text,
    x: box[0],
    baseline: box[1],
    width: box[2] - box[0],
    size: Math.max(4, size / scale),
    box,
    confidence,
    words: [{ text, box, confidence }],
    stacked: true,
  };
}

/** Lines looked at again because no reading found them; more are a drawing, not text. */
const MOST_MISSED = 24;
/** How sure such a line must be read to be kept. */
const MISSED_SURE = 70;

/**
 * The pieces of a picture that look like a line of text and where no line was surely read: no
 * sure line lies over them, nor they over one.
 */
function missedPieces(pieces: Piece[], lines: OcrLine[], scale: number, height: number): Piece[] {
  const read = lines
    .filter((line) => line.confidence >= MISSED_SURE)
    .map(
      ({ box: [x1, y1, x2, y2] }): Piece => ({
        x0: x1 * scale,
        y0: (height - y2) * scale,
        x1: x2 * scale,
        y1: (height - y1) * scale,
      }),
    );
  return pieces.filter((piece) => {
    const [wide, high] = [piece.x1 - piece.x0, piece.y1 - piece.y0];
    if (high < 6 || wide < high * 1.2) return false;
    return !read.some((line) => {
      if (isInside(piece, line) || isInside(line, piece)) return true;
      const across = Math.min(piece.x1, line.x1) - Math.max(piece.x0, line.x0);
      const down = Math.min(piece.y1, line.y1) - Math.max(piece.y0, line.y0);
      return across > 0 && down > 0 && across * down >= wide * high * 0.3;
    });
  });
}

/** A word on a photo, such as a sign, is at least this sure at first sight. */
const SURE_ON_PHOTO = 75;

/** Whether a picture has only a few pieces of text. */
const inFew = ({ length }: Piece[]) => length > 0 && length <= 20;

/** Every reading a picture of level text needs, put together. */
async function readWell(
  engine: Engine,
  { pixels, pieces, isGrainy, file: page }: Prepared,
  scale: number,
  height: number,
  /** Whether it is a page, and not some words on one that may be in another language. */
  isPage = true,
): Promise<RecognizedPage> {
  const recognized = (picture: Uint8Array, languages: Languages, layout: Layout) =>
    blocksOf(engine, picture, languages, layout);
  const read = async (languages: Languages, layout: Layout = "page") =>
    linesFromBlocks(await recognized(page, languages, layout), scale, height);
  /** The same text once more, every piece of it on a line of its own. */
  const readPieces = async (pieces: Piece[]) => {
    const { picture, rows } = sheetOf(pixels, pieces);
    const blocks = await recognized(greyPicture(picture), "eng", "list");
    return linesFromBlocks(onPage(blocks, rows), scale, height);
  };
  // After pages in other languages, the second engine starts at once, beside the first.
  const early =
    usual !== "Bengali" && pieces.length > 0
      ? readLatin(pixels, pieces).catch(() => undefined)
      : undefined;
  // Other pages are read at the same time and may change `usual` in between.
  let result = await read(usual);
  if (isGrainy && !hasWords(result.lines, SURE_ON_PHOTO)) {
    // A photo without text: more readings of its grain take long and find nothing.
    const latin = await (early ?? (pieces.length > 0 ? readLatin(pixels, pieces) : undefined));
    result.lines = latin ? linesFromBlocks(latin, scale, height).lines : [];
    if (!hasWords(result.lines, SURE_ON_PHOTO)) return { ...result, lines: [] };
    result = await read(usual);
  }
  const both = engine.languages === "ben+eng" ? result : undefined;
  let isBangla = banglaShare(result.lines) >= 0.02;
  let inPieces: OcrLine[] | undefined;
  if (isBangla && pieces.length > 0 && !hasSureBangla(result.lines)) {
    // No Bangla word is sure: blurred English is taken for Bangla too.
    inPieces = (await readPieces(pieces)).lines;
    isBangla = !isSure(inPieces);
  }
  if (isBangla) {
    if (both) result = await read("Bengali");
    result.lines = await merge(result.lines, (await read("ben")).lines);
    if (both) result.lines = await merge(result.lines, both.lines);
    // English words and numbers between the Bangla: dates, amounts, names, addresses.
    const latin = latinPieces(result.lines, scale, height);
    const reading = latin.length > 0 ? await readLatin(pixels, latin) : undefined;
    if (reading) {
      result.lines = await merge(result.lines, linesFromBlocks(reading, scale, height).lines, true);
    }
  } else {
    if (!both) result = await read("ben+eng");
    const latin = await (early ?? (pieces.length > 0 ? readLatin(pixels, pieces) : undefined));
    if (
      !latin &&
      !inPieces &&
      pieces.length > 0 &&
      (result.lines.length === 0 || worthLookingCloser(result.lines) || standSideBySide(pieces))
    ) {
      inPieces = (await readPieces(pieces)).lines;
    }
    if (inPieces) result.lines = await merge(result.lines, inPieces);
    // Specks taken for Bangla letters would keep out what the second engine read there.
    result.lines = withoutStrayBangla(result.lines);
    if (latin)
      // It reads digits better: "0" in a blurred amount is not taken for a "6" or an "8".
      result.lines = await merge(result.lines, linesFromBlocks(latin, scale, height).lines, true);
  }
  if (!isBangla || banglaShare(result.lines) < 0.02) {
    result.lines = withoutStrayBangla(result.lines);
  }
  if (!isGrainy && inFew(pieces) && !hasWords(result.lines, SURE_ON_PHOTO)) {
    // A few words on a large empty picture are missed, but not on a sheet of their own.
    const { picture, rows } = sheetOf(pixels, pieces);
    const sheet = greyPicture(picture);
    const readSheet = async (languages: Languages) => {
      const blocks = await recognized(sheet, languages, "list");
      return linesFromBlocks(onPage(blocks, rows), scale, height).lines;
    };
    const lines = await readSheet("Bengali");
    if (hasSureBangla(lines)) {
      result.lines = await merge(lines, await readSheet("ben"));
      isBangla = true;
    }
  }
  if (result.lines.length === 0 || worthLookingCloser(result.lines)) {
    // Where there are Latin words, the English data is needed; without it this is quicker.
    const latin = result.lines.some((line) => /[A-Za-z]{2}/.test(line.text));
    const scattered = await read(
      !latin && result.lines.length > 0 ? "Bengali" : isBangla ? "ben+eng" : "eng",
      "scattered",
    );
    result.lines = await merge(result.lines, scattered.lines);
  }
  // Lines that no reading found, such as words on a coloured button or a bar: each is read once
  // more on a sheet of its own, and kept when that reading is sure.
  const missed = missedPieces(pieces, result.lines, scale, height);
  if (missed.length > 0 && missed.length <= MOST_MISSED) {
    const { picture, rows } = sheetOf(pixels, missed);
    const sheet = greyPicture(picture);
    const readSheet = async (languages: Languages) =>
      linesFromBlocks(onPage(await recognized(sheet, languages, "list"), rows), scale, height)
        .lines;
    let found = await readSheet(isBangla ? "Bengali" : "ben+eng");
    if (hasSureBangla(found)) {
      found = await merge(found, await readSheet(isBangla ? "ben" : "Bengali"));
    } else {
      const latin = await readLatin(pixels, missed).catch(() => undefined);
      if (latin) found = await merge(found, linesFromBlocks(latin, scale, height).lines, true);
    }
    const sure = found.filter(
      (line) => line.confidence >= MISSED_SURE && /[\p{L}\p{N}]{2}/u.test(line.text),
    );
    if (sure.length > 0) result.lines = await merge(result.lines, sure);
  }
  // Pages of one document are mostly in one language.
  if (isPage && result.lines.length > 0)
    usual = banglaShare(result.lines) > 0.6 ? "Bengali" : "ben+eng";
  result.lines = await correctSpelling(result.lines, (word) => isKnownWord(dictionary, word));
  result.lines = inReadingOrder(
    withoutNoise(withListsInOrder(tidyLines(withLatinFixes(result.lines)))),
  );
  return result;
}

/**
 * Pictures coarser than the one that is read are drawn with soft edges. pdf.js draws them as hard
 * squares, and letters made of squares are read wrongly.
 */
function drawSmoothly(context: CanvasRenderingContext2D) {
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  Object.defineProperty(context, "imageSmoothingEnabled", {
    get: () => true,
    set: () => undefined,
  });
}

/** Lines of text are read best when they are about this many pixels high. */
const LINE_PIXELS = 36;
/** Lines lower than this are drawn larger before they are read, as small screenshot text is. */
const SMALL_LINE = 26;
/** A picture is drawn at most this many times larger for that. */
const MOST_ENLARGED = 3;

/** How high its lines of text are in pixels, in the middle; 0 when it has none. */
function lineHeight(pieces: Piece[]): number {
  const heights = pieces
    .filter(({ x0, y0, x1, y1 }) => x1 - x0 >= (y1 - y0) * 1.5)
    .map(({ y0, y1 }) => y1 - y0)
    .sort((a, b) => a - b);
  return heights.length > 0 ? heights[heights.length >> 1] : 0;
}

/** Part of a page drawn at `scale`, on white. Gives back the canvas, to be emptied after. */
async function drawArea(
  page: PDFPageProxy,
  [left, , right, top]: Box,
  height: number,
  scale: number,
): Promise<{ canvas: HTMLCanvasElement; context: CanvasRenderingContext2D }> {
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({
    scale,
    offsetX: -left * scale,
    offsetY: -(base.height - top) * scale,
  });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil((right - left) * scale);
  canvas.height = Math.ceil(height * scale);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    canvas.width = 0;
    throw new Error("This page could not be read.");
  }
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  drawSmoothly(context);
  await page.render({ canvasContext: context, viewport }).promise;
  return { canvas, context };
}

async function recognize(page: PDFPageProxy, area?: Area): Promise<RecognizedPage> {
  const base = page.getViewport({ scale: 1 });
  const box: Box = area?.box ?? [0, 0, base.width, base.height];
  const [left, bottom, right, top] = box;
  const width = right - left;
  const height = top - bottom;
  const wanted = Math.max(DPI / 72, Math.min(area?.density ?? 0, MAX_DPI / 72));
  const largest = MAX_SIDE / Math.max(width, height);
  let scale = Math.min(wanted, largest);
  let drawn = await drawArea(page, box, height, scale);
  try {
    let pixels = drawn.context.getImageData(0, 0, drawn.canvas.width, drawn.canvas.height);
    const key = await keyOf(pixels);
    // Read before, in this session or an earlier one: no engine is needed.
    let result = results.get(key) ?? (await keptReading(key));
    if (result) results.delete(key);
    else {
      let prepared = await preparePicture(pixels, key);
      // Small letters, as in screenshots, are read far better drawn larger.
      const high = lineHeight(prepared.pieces);
      const larger = Math.min(
        largest,
        scale * Math.min(MOST_ENLARGED, high > 0 ? LINE_PIXELS / high : 1),
      );
      if (high > 0 && high < SMALL_LINE && larger > scale * 1.2) {
        drawn.canvas.width = 0;
        scale = larger;
        drawn = await drawArea(page, box, height, scale);
        pixels = drawn.context.getImageData(0, 0, drawn.canvas.width, drawn.canvas.height);
        prepared = await preparePicture(pixels, await keyOf(pixels));
      }
      const ready = prepared;
      result = await withEngine((engine) => readAllWays(engine, ready, scale, height));
      const { canvas, context } = drawn;
      for (const line of result.lines) {
        const [x1, y1, x2, y2] = line.box;
        const x = Math.max(0, Math.floor(x1 * scale));
        const y = Math.max(0, Math.floor((height - y2) * scale));
        const wide = Math.min(canvas.width - x, Math.ceil((x2 - x1) * scale));
        const tall = Math.min(canvas.height - y, Math.ceil((y2 - y1) * scale));
        if (wide > 1 && tall > 1) {
          line.color = sampleTextColors(context.getImageData(x, y, wide, tall)).text;
        }
      }
      void keepReading(key, result);
    }
    results.set(key, result);
    if (results.size > RESULTS_KEPT) results.delete(results.keys().next().value!);
    return area ? moved(result, left, bottom) : result;
  } finally {
    drawn.canvas.width = 0;
  }
}

const movedBox = ([x1, y1, x2, y2]: Box, x: number, y: number): Box => [
  x1 + x,
  y1 + y,
  x2 + x,
  y2 + y,
];

/** A result from part of a page, in the points of the whole page. */
const moved = ({ lines, pictures }: RecognizedPage, x: number, y: number): RecognizedPage => ({
  lines: lines.map((line) => ({
    ...line,
    x: line.x + x,
    baseline: line.baseline + y,
    box: movedBox(line.box, x, y),
    ...(line.frame && {
      frame: { ...line.frame, x: line.frame.x + x, y: line.frame.y + y },
    }),
    words: line.words.map((word) => ({ ...word, box: movedBox(word.box, x, y) })),
  })),
  pictures: pictures.map((box) => movedBox(box, x, y)),
});

/** Read only a part of a page, such as one picture between paragraphs of text. */
export const recognizeArea = (page: PDFPageProxy, area: Area) => recognize(page, area);

const pages = new WeakMap<PDFPageProxy, Promise<RecognizedPage>>();

/** Pixels per point of the finest large picture of a page. */
async function pageDensity(page: PDFPageProxy): Promise<number> {
  const operators = await page.getOperatorList();
  const { width, height } = page.getViewport({ scale: 1 });
  const pictures = imageBoxes(operators.fnArray, operators.argsArray as unknown[][], IDENTITY);
  return pictures
    .filter((picture) => picture.width * picture.height > width * height * 0.1)
    .reduce((most, { pixels, width: wide, height: high }) => {
      return pixels ? Math.max(most, Math.sqrt((pixels[0] * pixels[1]) / (wide * high))) : most;
    }, 0);
}

/**
 * Read the text of a page from its picture. Places are in points as the page is shown, from its
 * bottom left corner. Each page is read once.
 */
export function recognizePage(page: PDFPageProxy): Promise<RecognizedPage> {
  let reading = pages.get(page);
  if (!reading) {
    reading = pageDensity(page).then((density) => {
      const { width, height } = page.getViewport({ scale: 1 });
      return recognize(page, { box: [0, 0, width, height], density });
    });
    pages.set(page, reading);
    reading.catch(() => pages.delete(page));
  }
  return reading;
}

/** What a page draws besides text, from its drawing operations. */
export function drawingOf(fnArray: number[], argsArray: unknown[][], area: number): PageDrawing {
  const { OPS } = pdfjsLib;
  let curves = 0;
  let picture = 0;
  let scale = 1;
  const stack: number[] = [];
  fnArray.forEach((fn, index) => {
    const args = argsArray[index] ?? [];
    if (fn === OPS.save) stack.push(scale);
    else if (fn === OPS.restore) scale = stack.pop() ?? scale;
    else if (fn === OPS.transform) {
      const [a, b, c, d] = args as number[];
      scale *= Math.abs(a * d - b * c);
    } else if (fn === OPS.constructPath && Array.isArray(args[0])) {
      for (const op of args[0] as number[]) {
        if (op === OPS.curveTo || op === OPS.curveTo2 || op === OPS.curveTo3) curves += 1;
      }
    } else if (
      fn === OPS.paintImageXObject ||
      fn === OPS.paintInlineImageXObject ||
      fn === OPS.paintImageMaskXObject
    ) {
      picture = Math.max(picture, scale / area);
    }
  });
  return { curves, picture };
}

/** Whether a page shows text that the PDF does not hold as text. */
export async function needsRecognition(
  page: PDFPageProxy,
  text: string,
  fontNames: string[] = [],
): Promise<boolean> {
  // Cheap check first: the drawing operations of a page full of real text are not needed.
  if (!mostlyDrawnText(text, fontNames, { curves: Infinity, picture: 1 })) return false;
  const operators = await page.getOperatorList();
  const { width, height } = page.getViewport({ scale: 1 });
  return mostlyDrawnText(
    text,
    fontNames,
    drawingOf(operators.fnArray, operators.argsArray as unknown[][], width * height),
  );
}
