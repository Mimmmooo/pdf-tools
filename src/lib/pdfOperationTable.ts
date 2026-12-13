import { applyAnnotations } from "../pdfAnnotations";
import { createBlankPdf, insertBlankPages, stampPages } from "../pdfCreate";
import { appendPdfs, rearrangePages, splitByRanges } from "../pdfOperations";

/** Operations that may run in the background worker. */
export const operations = {
  appendPdfs,
  applyAnnotations,
  createBlankPdf,
  insertBlankPages,
  rearrangePages,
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
