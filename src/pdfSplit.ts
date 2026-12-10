import { PDFDocument } from "pdf-lib";
import { parsePageRanges } from "./pdfPageRanges";

function copyDocumentMetadata(source: PDFDocument, output: PDFDocument): void {
  const title = source.getTitle();
  const author = source.getAuthor();
  const subject = source.getSubject();
  const keywords = source.getKeywords();
  const creator = source.getCreator();
  const producer = source.getProducer();
  const creationDate = source.getCreationDate();
  const modificationDate = source.getModificationDate();

  if (title) output.setTitle(title);
  if (author) output.setAuthor(author);
  if (subject) output.setSubject(subject);
  if (keywords) output.setKeywords(keywords);
  if (creator) output.setCreator(creator);
  if (producer) output.setProducer(producer);
  if (creationDate) output.setCreationDate(creationDate);
  if (modificationDate) output.setModificationDate(modificationDate);
}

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
  if (!(sourceBytes instanceof Uint8Array) || sourceBytes.byteLength === 0) {
    throw new Error("Choose a non-empty PDF before splitting.");
  }
  if (!Array.isArray(selections) || selections.length === 0) {
    throw new Error("Enter at least one page range to split.");
  }
  if (
    selections.some(
      (selection) => typeof selection !== "string" || !selection.trim(),
    )
  ) {
    throw new Error("Each page range must contain a page number or range.");
  }

  const source = await PDFDocument.load(sourceBytes);
  const pageCount = source.getPageCount();
  const parsedSelections = selections.map((selection) =>
    parsePageRanges(selection, pageCount),
  );

  const outputs: Uint8Array[] = [];
  for (const pageNumbers of parsedSelections) {
    const output = await PDFDocument.create();
    copyDocumentMetadata(source, output);
    const copiedPages = await output.copyPages(
      source,
      pageNumbers.map((pageNumber) => pageNumber - 1),
    );

    for (const page of copiedPages) {
      output.addPage(page);
    }

    outputs.push(await output.save());
  }

  return outputs;
}
