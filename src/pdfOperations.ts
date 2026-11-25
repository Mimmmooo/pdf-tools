import { PDFDocument, degrees } from "pdf-lib";

function assertPageNumber(pageNumber: number, pageCount: number): void {
  if (
    !Number.isInteger(pageNumber) ||
    pageNumber < 1 ||
    pageNumber > pageCount
  ) {
    throw new RangeError(`Page number must be between 1 and ${pageCount}.`);
  }
}

function uniquePageNumbers(pageNumbers: number[], pageCount: number): number[] {
  const unique = [...new Set(pageNumbers)];
  unique.forEach((pageNumber) => assertPageNumber(pageNumber, pageCount));
  return unique;
}

export async function mergePdfs(documents: Uint8Array[]): Promise<Uint8Array> {
  if (documents.length < 2) {
    throw new Error("Choose at least two PDF files to merge.");
  }

  const merged = await PDFDocument.create();
  for (const bytes of documents) {
    const source = await PDFDocument.load(bytes);
    const pages = await merged.copyPages(source, source.getPageIndices());
    pages.forEach((page) => merged.addPage(page));
  }
  return merged.save();
}

export async function extractPdfPages(
  bytes: Uint8Array,
  pageNumbers: number[],
): Promise<Uint8Array> {
  const source = await PDFDocument.load(bytes);
  const selected = uniquePageNumbers(pageNumbers, source.getPageCount());
  if (selected.length === 0) {
    throw new Error("Select at least one page to extract.");
  }

  const extracted = await PDFDocument.create();
  const pages = await extracted.copyPages(
    source,
    selected.map((pageNumber) => pageNumber - 1),
  );
  pages.forEach((page) => extracted.addPage(page));
  return extracted.save();
}

export async function deletePdfPages(
  bytes: Uint8Array,
  pageNumbers: number[],
): Promise<Uint8Array> {
  const document = await PDFDocument.load(bytes);
  const selected = uniquePageNumbers(pageNumbers, document.getPageCount());
  if (selected.length === 0) {
    throw new Error("Select at least one page to delete.");
  }
  if (selected.length >= document.getPageCount()) {
    throw new Error("A PDF must contain at least one page.");
  }

  selected
    .sort((left, right) => right - left)
    .forEach((pageNumber) => document.removePage(pageNumber - 1));
  return document.save();
}

export async function reorderPdfPages(
  bytes: Uint8Array,
  pageOrder: number[],
): Promise<Uint8Array> {
  const source = await PDFDocument.load(bytes);
  const pageCount = source.getPageCount();
  if (
    pageOrder.length !== pageCount ||
    new Set(pageOrder).size !== pageCount
  ) {
    throw new Error("Page order must contain every page exactly once.");
  }
  pageOrder.forEach((pageNumber) => assertPageNumber(pageNumber, pageCount));

  const reordered = await PDFDocument.create();
  const pages = await reordered.copyPages(
    source,
    pageOrder.map((pageNumber) => pageNumber - 1),
  );
  pages.forEach((page) => reordered.addPage(page));
  return reordered.save();
}

export async function rotatePdfPage(
  bytes: Uint8Array,
  pageNumber: number,
  rotation: 90 | 180 | 270,
): Promise<Uint8Array> {
  const document = await PDFDocument.load(bytes);
  assertPageNumber(pageNumber, document.getPageCount());
  const page = document.getPage(pageNumber - 1);
  const currentAngle = page.getRotation().angle;
  page.setRotation(degrees((currentAngle + rotation) % 360));
  return document.save();
}
