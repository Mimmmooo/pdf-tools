import { applyAnnotations } from "./pdf/pdfAnnotations";
import { createBlankPdf, insertBlankPages, stampPages } from "./pdf/pdfCreate";
import { appendPdfs, rearrangePages, selectPages, splitByRanges } from "./pdf/pdfOperations";

/** Operations that may run in the background worker. */
export const operations = {
  appendPdfs,
  applyAnnotations,
  createBlankPdf,
  insertBlankPages,
  rearrangePages,
  selectPages,
  splitByRanges,
  stampPages,
};

export type OperationName = keyof typeof operations;
type Operations = typeof operations;
export type OperationArgs<K extends OperationName> = Parameters<Operations[K]>;
export type OperationResult<K extends OperationName> = Awaited<ReturnType<Operations[K]>>;

export interface OperationRequest {
  id: number;
  name: OperationName;
  args: unknown[];
}

export type OperationResponse = { id: number; result: unknown } | { id: number; error: string };
