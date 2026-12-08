import { PDFDocument } from "pdf-lib";
import { parsePageRanges } from "./pdfPageRanges";

/**
 * Create one standalone PDF for each page-range selection.
 *
 * Page selections use the same one-based syntax as the Organize Pages tools.
 * Each returned Uint8Array is a complete PDF and remains entirely in memory;
 * callers can save it with the normal OS file workflow.
 */
export async function splitPdfByPageRanges(
  sourceBytes: Uint8Array,
  selections: string[],
): Promise<Uint8Array[]> {
  if (selections.length === 0) {
    throw new Error("Enter at least one page range to split.");
  }

  const source = await PDFDocument.load(sourceBytes);
  const pageCount = source.getPageCount();

  return Promise.all(
    selections.map(async (selection) => {
      const pageNumbers = parsePageRanges(selection, pageCount);
      const output = await PDFDocument.create();
      const copiedPages = await output.copyPages(
        source,
        pageNumbers.map((pageNumber) => pageNumber - 1),
      );

      for (const page of copiedPages) {
        output.addPage(page);
      }

      return output.save();
    }),
  );
}
