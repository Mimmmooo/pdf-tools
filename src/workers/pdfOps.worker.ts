import { operations } from "../lib/pdfOperationTable";
import type { OperationName, OperationRequest, OperationResponse } from "../lib/pdfOperationTable";

// Heavy pdf-lib work runs here so the window stays responsive on large files.
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<OperationRequest>) => void) | null;
  postMessage: (message: OperationResponse) => void;
};

scope.onmessage = async (event) => {
  const { id, name, args } = event.data;
  let response: OperationResponse;
  try {
    const run = operations[name as OperationName] as (...input: unknown[]) => Promise<unknown>;
    response = { id, result: await run(...args) };
  } catch (error) {
    response = { id, error: error instanceof Error ? error.message : String(error) };
  }
  scope.postMessage(response);
};
