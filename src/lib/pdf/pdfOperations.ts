import { PDFDocument, degrees } from "pdf-lib";
import { copyPagesWithLinks, writeOutline } from "./pdfDestinations";
import { parsePageRanges } from "./pdfPageRanges";

/** One page of an output document: which source page, and extra rotation. */
export interface PageEdit {
  /** One-based page number in the source document. */
  source: number;
  /** Clockwise rotation to add, in multiples of 90 degrees. */
  rotation: number;
}

const normalizeAngle = (angle: number) => ((angle % 360) + 360) % 360;

function copyMetadata(source: PDFDocument, output: PDFDocument): void {
  const title = source.getTitle();
  const author = source.getAuthor();
  const subject = source.getSubject();
  const keywords = source.getKeywords();
  const creator = source.getCreator();
  const creationDate = source.getCreationDate();

  if (title) output.setTitle(title);
  if (author) output.setAuthor(author);
  if (subject) output.setSubject(subject);
  if (keywords) output.setKeywords([keywords]);
  if (creator) output.setCreator(creator);
  if (creationDate) output.setCreationDate(creationDate);
  output.setProducer("PDF Studio");
  output.setModificationDate(new Date());
}

export async function loadSource(bytes: Uint8Array): Promise<PDFDocument> {
  if (bytes.byteLength === 0) throw new Error("The PDF is empty.");
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (error) {
    if (error instanceof Error && /encrypt/i.test(error.message)) {
      throw new Error("Password-protected PDFs cannot be edited yet.");
    }
    throw error;
  }
}

/**
 * Build a new PDF from pages of `bytes`, in the given order and with the given
 * extra rotation. Deleting, reordering, rotating and extracting are all this
 * operation. The output is rebuilt from scratch, so content only used by
 * removed pages is dropped and the file shrinks accordingly. The contents list and the links
 * between pages are carried over.
 */
export async function rearrangePages(bytes: Uint8Array, edits: PageEdit[]): Promise<Uint8Array> {
  const source = await loadSource(bytes);
  const pageCount = source.getPageCount();
  if (edits.length === 0) throw new Error("A PDF must contain at least one page.");
  for (const edit of edits) {
    if (!Number.isInteger(edit.source) || edit.source < 1 || edit.source > pageCount) {
      throw new RangeError(`Page ${edit.source} does not exist in this ${pageCount}-page PDF.`);
    }
    if (edit.rotation % 90 !== 0) throw new RangeError("Pages rotate in steps of 90 degrees.");
  }

  const output = await PDFDocument.create({ updateMetadata: false });
  copyMetadata(source, output);
  const { pages, outline } = copyPagesWithLinks(
    source,
    output,
    edits.map((edit) => edit.source - 1),
  );
  pages.forEach((page, index) => {
    const extra = edits[index].rotation;
    if (extra !== 0) {
      page.setRotation(degrees(normalizeAngle(page.getRotation().angle + extra)));
    }
  });
  writeOutline(output, outline);
  return output.save();
}

/** A new PDF containing only the given one-based pages, in that order. */
export function extractPages(bytes: Uint8Array, pageNumbers: number[]): Promise<Uint8Array> {
  if (pageNumbers.length === 0) throw new Error("Select at least one page to extract.");
  return rearrangePages(
    bytes,
    pageNumbers.map((source) => ({ source, rotation: 0 })),
  );
}

/** A new PDF with the pages of a selection such as "1, 3-5", in that order. */
export async function selectPages(bytes: Uint8Array, selection: string): Promise<Uint8Array> {
  return extractPages(bytes, parsePageRanges(selection, await getPageCount(bytes)));
}

/** One PDF per page-range selection such as "1-3" or "4, 6-8". */
export async function splitByRanges(
  bytes: Uint8Array,
  selections: string[],
): Promise<Uint8Array[]> {
  if (selections.length === 0) throw new Error("Enter at least one page range to split.");
  const pageCount = (await loadSource(bytes)).getPageCount();
  const parsed = selections.map((selection) => parsePageRanges(selection, pageCount));
  const outputs: Uint8Array[] = [];
  for (const pageNumbers of parsed) outputs.push(await extractPages(bytes, pageNumbers));
  return outputs;
}

/** Append every page of `others` to the end of `base`, and their contents lists to its own. */
export async function appendPdfs(base: Uint8Array, others: Uint8Array[]): Promise<Uint8Array> {
  if (others.length === 0) throw new Error("Choose at least one PDF to add.");
  const source = await loadSource(base);
  const output = await PDFDocument.create({ updateMetadata: false });
  copyMetadata(source, output);

  const documents = [source, ...(await Promise.all(others.map(loadSource)))];
  const outline = documents.flatMap(
    (document) => copyPagesWithLinks(document, output, document.getPageIndices()).outline,
  );
  writeOutline(output, outline);
  return output.save();
}

export async function getPageCount(bytes: Uint8Array): Promise<number> {
  return (await loadSource(bytes)).getPageCount();
}
