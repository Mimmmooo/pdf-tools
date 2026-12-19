// The legacy build supports older system webviews (older macOS Safari and
// Linux WebKitGTK) that the modern build would fail on.
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import type { PDFDocumentProxy } from "pdfjs-dist";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

export type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
export { pdfjsLib };

export class PasswordRequiredError extends Error {
  constructor(public readonly incorrect: boolean) {
    super(incorrect ? "Incorrect password." : "This PDF is password protected.");
  }
}

export interface LoadedPdf {
  pdf: PDFDocumentProxy;
  destroy: () => Promise<void>;
}

/**
 * Open a PDF with pdf.js. The bytes are copied because pdf.js transfers the
 * buffer to its worker, which would empty the caller's copy.
 */
export async function loadPdf(bytes: Uint8Array, password?: string): Promise<LoadedPdf> {
  const task = pdfjsLib.getDocument({
    data: bytes.slice(),
    password,
    isEvalSupported: false,
    // Keeps the font files, so edited text can be written in the PDF's own fonts.
    fontExtraProperties: true,
  });
  try {
    const pdf = await task.promise;
    return { pdf, destroy: () => task.destroy() };
  } catch (error) {
    void task.destroy();
    if (error instanceof Error && error.name === "PasswordException") {
      throw new PasswordRequiredError(password !== undefined);
    }
    throw error;
  }
}
