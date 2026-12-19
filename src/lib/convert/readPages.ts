import type { PDFDocumentProxy, PDFPageProxy } from "../pdfjs";
import { OCR_PAGES_AT_ONCE } from "../ocr/ocr";

/**
 * Work through all pages, a few at a time, and give the results in page order. Pages are let go
 * afterwards, so long documents do not fill the memory.
 */
export async function eachPage<T>(
  pdf: PDFDocumentProxy,
  work: (page: PDFPageProxy, index: number) => Promise<T>,
  onProgress?: (done: number, total: number) => void,
): Promise<T[]> {
  const results = new Array<T>(pdf.numPages);
  let next = 0;
  let done = 0;
  let failed = false;
  const run = async () => {
    while (next < pdf.numPages && !failed) {
      const index = next;
      next += 1;
      try {
        const page = await pdf.getPage(index + 1);
        results[index] = await work(page, index);
        page.cleanup();
      } catch (error) {
        failed = true;
        throw error;
      }
      done += 1;
      onProgress?.(done, pdf.numPages);
    }
  };
  await Promise.all(Array.from({ length: Math.min(OCR_PAGES_AT_ONCE, pdf.numPages) }, run));
  return results;
}
