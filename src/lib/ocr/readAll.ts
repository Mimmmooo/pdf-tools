import type { PDFDocumentProxy } from "../pdfjs";
import { OCR_PAGES_AT_ONCE } from "./ocr";
import { readPictureText } from "./pictureText";

/**
 * Read the pictures of every page of a PDF, so their text can be selected, searched and edited
 * everywhere at once. Pages read before are ready at once. Gives how many lines were found, or
 * null when `signal` stopped it.
 */
export async function readAllPictures(
  pdf: PDFDocumentProxy,
  onProgress: (done: number, total: number) => void,
  signal: AbortSignal,
): Promise<number | null> {
  const total = pdf.numPages;
  let next = 1;
  let done = 0;
  let lines = 0;
  // A few pages at a time, from the first, so a page being looked at still comes in between.
  const work = async () => {
    while (next <= total && !signal.aborted) {
      const page = await pdf.getPage(next++);
      const read = await readPictureText(page, signal);
      lines += read?.lines.length ?? 0;
      done += 1;
      if (!signal.aborted) onProgress(done, total);
    }
  };
  await Promise.all(Array.from({ length: Math.min(OCR_PAGES_AT_ONCE, total) }, work));
  return signal.aborted ? null : lines;
}
