import type { ImageLike, Worker as Recognizer } from "tesseract.js";
import simdCore from "tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url";
import plainCore from "tesseract.js-core/tesseract-core-lstm.wasm.js?url";
import workerPath from "tesseract.js/dist/worker.min.js?url";
import type { Box } from "../annotations";
import { leanAgain } from "./deskew";
import { readLatin } from "./latin";
import { keepReading, keptReading } from "./kept";
import { greyPicture } from "./pictureFile";
import { pictureKey, prepare } from "./prepare";
import type { Prepared } from "./prepare";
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
  isSure,
  linesFromBlocks,
  mergeReadings,
  mostlyDrawnText,
  tidyLines,
  withoutNoise,
  withoutStrayBangla,
  worthLookingCloser,
} from "./ocrLines";
import type { OcrLine, PageDrawing } from "./ocrLines";
import { onPage, sheetOf, standSideBySide } from "./pieces";
import type { Piece } from "./pieces";
import { correctSpelling } from "./spelling";
import { withLatinFixes } from "./latinFixes";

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
async function preparePicture({ data, width, height }: ImageData, key: string): Promise<Prepared> {
  const answer = await askPreparer({
    picture: { data: new Uint8ClampedArray(data), width, height },
    key,
  });
  if (answer && "prepared" in answer) return answer.prepared;
  return prepare({ data: new Uint8ClampedArray(data), width, height }, key);
}

/** Every reading a picture needs, put together. */
async function readWell(
  engine: Engine,
  { pixels, pieces, file: page }: Prepared,
  scale: number,
  height: number,
): Promise<RecognizedPage> {
  const recognized = async (picture: Uint8Array, languages: Languages, layout: Layout) => {
    const recognizer = await speak(engine, languages, layout);
    const { data } = await recognizer.recognize(
      // The engine also takes the bytes of a picture file, which its types leave out.
      picture as unknown as ImageLike,
      {},
      { blocks: true, text: false },
    );
    return data.blocks ?? [];
  };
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
  const both = engine.languages === "ben+eng" ? result : undefined;
  let isBangla = banglaShare(result.lines) >= 0.02;
  let inPieces: OcrLine[] | undefined;
  if (isBangla && pieces.length > 0 && banglaShare(withoutStrayBangla(result.lines)) < 0.02) {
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
  if (result.lines.length === 0 || worthLookingCloser(result.lines)) {
    // Where there are Latin words, the English data is needed; without it this is quicker.
    const latin = result.lines.some((line) => /[A-Za-z]{2}/.test(line.text));
    const scattered = await read(
      !latin && result.lines.length > 0 ? "Bengali" : isBangla ? "ben+eng" : "eng",
      "scattered",
    );
    result.lines = await merge(result.lines, scattered.lines);
  }
  // Pages of one document are mostly in one language.
  if (result.lines.length > 0) usual = banglaShare(result.lines) > 0.6 ? "Bengali" : "ben+eng";
  result.lines = await correctSpelling(result.lines, (word) => isKnownWord(dictionary, word));
  result.lines = withoutNoise(tidyLines(withLatinFixes(result.lines)));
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

async function recognize(page: PDFPageProxy, area?: Area): Promise<RecognizedPage> {
  const base = page.getViewport({ scale: 1 });
  const [left, bottom, right, top] = area?.box ?? [0, 0, base.width, base.height];
  const width = right - left;
  const height = top - bottom;
  const wanted = Math.max(DPI / 72, Math.min(area?.density ?? 0, MAX_DPI / 72));
  const scale = Math.min(wanted, MAX_SIDE / Math.max(width, height));
  const viewport = page.getViewport({
    scale,
    offsetX: -left * scale,
    offsetY: -(base.height - top) * scale,
  });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  try {
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("This page could not be read.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    drawSmoothly(context);
    await page.render({ canvasContext: context, viewport }).promise;
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const key = await keyOf(pixels);
    // Read before, in this session or an earlier one: no engine is needed.
    let result = results.get(key) ?? (await keptReading(key));
    if (result) results.delete(key);
    else {
      result = await withEngine(async (engine) => {
        const prepared = await preparePicture(pixels, key);
        const read = await readWell(engine, prepared, scale, height);
        read.lines = leanAgain(read.lines, prepared.lean, canvas.width / scale, height);
        return read;
      });
      for (const line of result.lines) {
        const [x1, y1, x2, y2] = line.box;
        const x = Math.max(0, Math.floor(x1 * scale));
        const y = Math.max(0, Math.floor((height - y2) * scale));
        const wide = Math.min(canvas.width - x, Math.ceil((x2 - x1) * scale));
        const high = Math.min(canvas.height - y, Math.ceil((y2 - y1) * scale));
        if (wide > 1 && high > 1) {
          line.color = sampleTextColors(context.getImageData(x, y, wide, high)).text;
        }
      }
      void keepReading(key, result);
    }
    results.set(key, result);
    if (results.size > RESULTS_KEPT) results.delete(results.keys().next().value!);
    return area ? moved(result, left, bottom) : result;
  } finally {
    canvas.width = 0;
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
