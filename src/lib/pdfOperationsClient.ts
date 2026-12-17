import { logError, logInfo } from "./log";
import { operations } from "./pdfOperationTable";
import type {
  OperationArgs,
  OperationName,
  OperationRequest,
  OperationResponse,
  OperationResult,
} from "./pdfOperationTable";

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };

let worker: Worker | null = null;
let workerUnavailable = false;
let nextId = 1;
const pending = new Map<number, Pending>();

function failAll(message: string) {
  for (const { reject } of pending.values()) reject(new Error(message));
  pending.clear();
}

function getWorker(): Worker | null {
  if (worker || workerUnavailable) return worker;
  try {
    worker = new Worker(new URL("../workers/pdfOps.worker.ts", import.meta.url), {
      type: "module",
    });
  } catch (error) {
    logError("PDF worker could not start; using the main thread.", error);
    workerUnavailable = true;
    return null;
  }
  worker.onmessage = (event: MessageEvent<OperationResponse>) => {
    const response = event.data;
    const entry = pending.get(response.id);
    if (!entry) return;
    pending.delete(response.id);
    logInfo(`PDF operation #${response.id} ${"error" in response ? "failed" : "finished"}`);
    if ("error" in response) entry.reject(new Error(response.error));
    else entry.resolve(response.result);
  };
  worker.onerror = (event) => {
    logError("PDF worker crashed:", event.message || event);
    failAll("The PDF operation stopped unexpectedly.");
    worker?.terminate();
    worker = null;
  };
  return worker;
}

/**
 * Run a PDF operation in the background worker, or on the main thread when
 * workers are unavailable.
 */
export function runPdfOperation<K extends OperationName>(
  name: K,
  ...args: OperationArgs<K>
): Promise<OperationResult<K>> {
  const target = getWorker();
  if (!target) {
    const run = operations[name] as unknown as (
      ...input: OperationArgs<K>
    ) => Promise<OperationResult<K>>;
    return run(...args);
  }

  const id = nextId++;
  logInfo(`PDF operation ${name} #${id} started`);
  return new Promise<OperationResult<K>>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
    const request: OperationRequest = { id, name, args };
    target.postMessage(request);
  });
}
