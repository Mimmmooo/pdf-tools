/// <reference lib="webworker" />
import { InferenceSession, Tensor, env } from "onnxruntime-web/wasm";
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import { HEIGHT, decode } from "./latinReading";
import type { Letter } from "./latinReading";

/**
 * Reads lines of Latin text with a PaddleOCR model, away from the page so that it stays smooth.
 * Gets the model's address once, then lines; answers each line with its letters.
 */

export type LatinRequest =
  | { id: number; model: string; alphabet: string }
  | { id: number; data: Float32Array; width: number };

export type LatinAnswer =
  | { id: number; letters: Letter[]; steps: number }
  | { id: number; ready: true }
  | { id: number; error: string };

let session: InferenceSession | undefined;
let alphabet: string[] = [];

async function answer(request: LatinRequest): Promise<LatinAnswer> {
  if ("model" in request) {
    env.wasm.wasmPaths = { wasm: new URL(wasm, self.location.href).href };
    env.wasm.numThreads = 1;
    const [model, letters] = await Promise.all(
      [request.model, request.alphabet].map(async (address) => {
        const response = await fetch(address);
        if (!response.ok) throw new Error(`${address}: ${response.status}`);
        return response;
      }),
    );
    // Class 0 is "no letter", the last one a space.
    alphabet = ["", ...(await letters.text()).split("\n").filter((line) => line !== ""), " "];
    session = await InferenceSession.create(new Uint8Array(await model.arrayBuffer()), {
      executionProviders: ["wasm"],
    });
    return { id: request.id, ready: true };
  }
  if (!session) throw new Error("The model is not loaded.");
  const input = new Tensor("float32", request.data, [1, 3, HEIGHT, request.width]);
  const output = await session.run({ [session.inputNames[0]]: input });
  const scores = output[session.outputNames[0]];
  const [, steps, classes] = scores.dims;
  const letters = decode(scores.data as Float32Array, steps, classes, alphabet);
  input.dispose();
  scores.dispose();
  return { id: request.id, letters, steps };
}

self.onmessage = (event: MessageEvent<LatinRequest>) => {
  answer(event.data).then(
    (result) => self.postMessage(result),
    (error: unknown) =>
      self.postMessage({
        id: event.data.id,
        error: error instanceof Error ? error.message : String(error),
      }),
  );
};
