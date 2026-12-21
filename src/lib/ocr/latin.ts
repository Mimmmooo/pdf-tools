import type { Pixels } from "../pageColors";
import { blockOf, cropOf } from "./latinReading";
import type { RecognizedBlock } from "./ocrLines";
import type { Piece } from "./pieces";
import type { LatinAnswer, LatinRequest } from "./latinWorker";

/**
 * A second engine for Latin letters, numbers and signs. It reads them more exactly than the first
 * in small, blurred and compressed pictures, and it gets other letters wrong, so each reading
 * corrects the other. Without it (a very old system), the first engine reads alone.
 */

/** A line that takes longer than this means that the engine does not work here. */
const TOO_LONG_MS = 60_000;
const IDLE_MS = 60_000;

/** Engines reading the pieces of one picture side by side; each takes about 60 MB. */
const ENGINES = (navigator.hardwareConcurrency || 2) >= 4 ? 2 : 1;

let workers: Worker[] = [];
let starting: Promise<Worker[]> | undefined;
let broken = false;
let next = 0;
let busy = 0;
let idleTimer: ReturnType<typeof setTimeout> | undefined;
const waiting = new Map<number, (answer: LatinAnswer) => void>();

function stop() {
  for (const worker of workers) worker.terminate();
  workers = [];
  starting = undefined;
  for (const done of waiting.values()) done({ id: -1, error: "stopped" });
  waiting.clear();
}

function ask(engine: Worker, request: Omit<LatinRequest, "id">, moved: Transferable[] = []) {
  const id = (next += 1);
  return new Promise<LatinAnswer>((resolve) => {
    const timer = setTimeout(() => {
      broken = true;
      stop();
    }, TOO_LONG_MS);
    waiting.set(id, (answer) => {
      clearTimeout(timer);
      resolve(answer);
    });
    engine.postMessage({ ...request, id } as LatinRequest, moved);
  });
}

const absolute = (path: string) => new URL(path, document.baseURI).href;

async function startOne(): Promise<Worker> {
  const started = new Worker(new URL("./latinWorker.ts", import.meta.url), { type: "module" });
  started.onmessage = (event: MessageEvent<LatinAnswer>) => {
    waiting.get(event.data.id)?.(event.data);
    waiting.delete(event.data.id);
  };
  started.onerror = () => {
    broken = true;
    stop();
  };
  workers.push(started);
  const answer = await ask(started, {
    model: absolute("ocr/latin.onnx"),
    alphabet: absolute("ocr/latin.txt"),
  });
  if ("error" in answer) throw new Error(answer.error);
  return started;
}

function engines(): Promise<Worker[]> {
  if (broken) return Promise.resolve([]);
  starting ??= Promise.all(Array.from({ length: ENGINES }, startOne)).catch(() => {
    broken = true;
    stop();
    return [];
  });
  return starting;
}

const surenessOf = (block: RecognizedBlock | undefined) =>
  block?.paragraphs[0].lines[0].confidence ?? 0;

const isClear = (block: RecognizedBlock | undefined) => surenessOf(block) >= 85;

/**
 * The pieces of text of an evened-out picture, read by the second engine, as the first engine
 * gives its results. Nothing when the engine cannot run.
 */
export async function readLatin(
  pixels: Pixels,
  pieces: Piece[],
): Promise<RecognizedBlock[] | undefined> {
  busy += 1;
  clearTimeout(idleTimer);
  try {
    const readers = await engines();
    if (readers.length === 0) return undefined;
    const blocks: Array<RecognizedBlock | undefined> = [];
    let failed = false;
    let taken = 0;
    // Each engine takes the next piece when it is done with one.
    await Promise.all(
      readers.map(async (reader) => {
        while (!failed && taken < pieces.length) {
          const at = taken;
          taken += 1;
          const read = async (blank: number) => {
            const crop = cropOf(pixels, pieces[at], blank);
            const answer = await ask(reader, { data: crop.data, width: crop.width }, [
              crop.data.buffer,
            ]);
            if ("error" in answer) failed = true;
            if (!("letters" in answer)) return undefined;
            return blockOf(answer.letters, answer.steps, crop, pieces[at]);
          };
          blocks[at] = await read(0);
          // A letter or digit on its own is often only seen with more paper around it.
          const { x0, y0, x1, y1 } = pieces[at];
          if (!failed && x1 - x0 < (y1 - y0) * 1.5 && !isClear(blocks[at])) {
            const again = await read(1);
            if (surenessOf(again) > surenessOf(blocks[at])) blocks[at] = again;
          }
        }
      }),
    );
    return failed ? undefined : blocks.filter((block) => block !== undefined);
  } finally {
    busy -= 1;
    // They stop when no picture has been read for a while.
    if (busy === 0) idleTimer = setTimeout(stop, IDLE_MS);
  }
}
