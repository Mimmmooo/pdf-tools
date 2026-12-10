import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { splitPdfByPageRanges } from "./pdfSplit";

async function createPdf(pageCount: number): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  for (let page = 0; page < pageCount; page += 1) {
    document.addPage([300 + page, 400]);
  }
  return document.save();
}

describe("splitPdfByPageRanges", () => {
  it("creates a separate PDF for each requested range", async () => {
    const source = await createPdf(5);
    const outputs = await splitPdfByPageRanges(source, ["1-2", "4, 5"]);

    expect(outputs).toHaveLength(2);
    const first = await PDFDocument.load(outputs[0]);
    const second = await PDFDocument.load(outputs[1]);
    expect(first.getPageCount()).toBe(2);
    expect(second.getPageCount()).toBe(2);
  });

  it("preserves page order and removes duplicate page numbers", async () => {
    const source = await createPdf(4);
    const [output] = await splitPdfByPageRanges(source, ["3, 1, 3-4"]);
    const extracted = await PDFDocument.load(output);

    expect(
      extracted.getPages().map((page) => page.getWidth()),
    ).toEqual([302, 300, 303]);
  });

  it("rejects an empty selection list", async () => {
    const source = await createPdf(2);
    await expect(splitPdfByPageRanges(source, [])).rejects.toThrow(
      "Enter at least one page range to split.",
    );
  });

  it("rejects an empty source before attempting to parse it", async () => {
    await expect(
      splitPdfByPageRanges(new Uint8Array(), ["1"]),
    ).rejects.toThrow("Choose a non-empty PDF before splitting.");
  });

  it("rejects blank selections with a clear validation message", async () => {
    const source = await createPdf(2);
    await expect(splitPdfByPageRanges(source, ["1", "  "])).rejects.toThrow(
      "Each page range must contain a page number or range.",
    );
  });

  it("rejects ranges outside the source document", async () => {
    const source = await createPdf(2);
    await expect(splitPdfByPageRanges(source, ["1-3"])).rejects.toThrow(
      "exceeds the document's 2 pages",
    );
  });
});
