import type { Worker as Recognizer } from "tesseract.js";
import simdCore from "tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url";
import plainCore from "tesseract.js-core/tesseract-core-lstm.wasm.js?url";
import workerPath from "tesseract.js/dist/worker.min.js?url";
import type { Box } from "../annotations";
import { sampleTextColors } from "../pageColors";
import { pdfjsLib } from "../pdfjs";
import type { PDFPageProxy } from "../pdfjs";
import {
  banglaShare,
  linesFromBlocks,
  mergeReadings,
  mostlyDrawnText,
  pageConfidence,
  worthSecondReading,
} from "./ocrLines";
import type { OcrLine, PageDrawing } from "./ocrLines";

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
 * Bangla is read with its own data alone: together with the English data, some Bangla words come
 * out as Latin letters, and it takes twice as long.
 */
type Languages = "ben" | "ben+eng";

interface Engine {
  recognizer: Recognizer;
  languages: Languages;
}

async function setUp(recognizer: Recognizer) {
  const { PSM } = (await import("tesseract.js")).default;
  await recognizer.setParameters({
    tessedit_pageseg_mode: PSM.AUTO,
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
  await setUp(recognizer);
  return { recognizer, languages: "ben+eng" };
}

async function speak(engine: Engine, languages: Languages): Promise<Recognizer> {
  if (engine.languages !== languages) {
    await engine.recognizer.reinitialize(languages);
    await setUp(engine.recognizer);
    engine.languages = languages;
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
let usual: Languages = "ben";

async function recognize(page: PDFPageProxy): Promise<RecognizedPage> {
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(DPI / 72, MAX_SIDE / Math.max(base.width, base.height));
  return withEngine(async (engine) => {
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("This page could not be read.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: context, viewport }).promise;
    const read = async (languages: Languages): Promise<RecognizedPage> => {
      const recognizer = await speak(engine, languages);
      const { data } = await recognizer.recognize(canvas, {}, { blocks: true, text: false });
      return linesFromBlocks(data.blocks ?? [], scale, base.height);
    };
    let result = await read(usual);
    if (usual === "ben+eng" && banglaShare(result.lines) > 0.6) {
      usual = "ben";
      result = await read(usual);
    }
    if (usual === "ben" && worthSecondReading(result.lines)) {
      const second = await read("ben+eng");
      if (banglaShare(second.lines) < 0.3) {
        // A page in another language: the next ones probably are too.
        usual = "ben+eng";
        if (pageConfidence(second.lines) > pageConfidence(result.lines)) result = second;
      } else result.lines = mergeReadings(result.lines, second.lines);
    }
    for (const line of result.lines) {
      const [x1, y1, x2, y2] = line.box;
      const left = Math.max(0, Math.floor(x1 * scale));
      const top = Math.max(0, Math.floor((base.height - y2) * scale));
      const width = Math.min(canvas.width - left, Math.ceil((x2 - x1) * scale));
      const height = Math.min(canvas.height - top, Math.ceil((y2 - y1) * scale));
      if (width > 1 && height > 1) {
        line.color = sampleTextColors(context.getImageData(left, top, width, height)).text;
      }
    }
    canvas.width = 0;
    return result;
  });
}

const pages = new WeakMap<PDFPageProxy, Promise<RecognizedPage>>();

/**
 * Read the text of a page from its picture. Places are in points as the page is shown, from its
 * bottom left corner. Each page is read once.
 */
export function recognizePage(page: PDFPageProxy): Promise<RecognizedPage> {
  let reading = pages.get(page);
  if (!reading) {
    reading = recognize(page);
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
