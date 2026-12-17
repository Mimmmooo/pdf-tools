import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  appendPdfs,
  extractPages,
  getPageCount,
  rearrangePages,
  splitByRanges,
} from "../src/lib/pdf/pdfOperations";

/** A PDF whose pages have widths 300, 301, 302… so they can be told apart. */
async function createPdf(pageCount: number, firstWidth = 300): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  for (let page = 0; page < pageCount; page += 1) {
    document.addPage([firstWidth + page, 400]);
  }
  document.setTitle("Quarterly report");
  return document.save();
}

async function widths(bytes: Uint8Array): Promise<number[]> {
  const document = await PDFDocument.load(bytes);
  return document.getPages().map((page) => page.getWidth());
}

async function rotations(bytes: Uint8Array): Promise<number[]> {
  const document = await PDFDocument.load(bytes);
  return document.getPages().map((page) => page.getRotation().angle);
}

describe("rearrangePages", () => {
  it("reorders, drops and rotates pages", async () => {
    const source = await createPdf(4);
    const output = await rearrangePages(source, [
      { source: 3, rotation: 90 },
      { source: 1, rotation: 0 },
      { source: 4, rotation: -90 },
    ]);
    expect(await widths(output)).toEqual([302, 300, 303]);
    expect(await rotations(output)).toEqual([90, 0, 270]);
  });

  it("adds to an existing page rotation", async () => {
    const rotated = await rearrangePages(await createPdf(1), [{ source: 1, rotation: 270 }]);
    const again = await rearrangePages(rotated, [{ source: 1, rotation: 180 }]);
    expect(await rotations(again)).toEqual([90]);
  });

  it("keeps the title and marks PDF Studio as producer", async () => {
    const output = await rearrangePages(await createPdf(2), [{ source: 2, rotation: 0 }]);
    const document = await PDFDocument.load(output, { updateMetadata: false });
    expect(document.getTitle()).toBe("Quarterly report");
    expect(document.getProducer()).toBe("PDF Studio");
  });

  it("rejects empty output, missing pages and odd angles", async () => {
    const source = await createPdf(2);
    await expect(rearrangePages(source, [])).rejects.toThrow("at least one page");
    await expect(rearrangePages(source, [{ source: 3, rotation: 0 }])).rejects.toThrow(
      "does not exist",
    );
    await expect(rearrangePages(source, [{ source: 1, rotation: 45 }])).rejects.toThrow("90");
  });

  it("rejects bytes that are not a PDF", async () => {
    await expect(rearrangePages(new Uint8Array(), [{ source: 1, rotation: 0 }])).rejects.toThrow(
      "empty",
    );
    await expect(
      rearrangePages(new TextEncoder().encode("hello"), [{ source: 1, rotation: 0 }]),
    ).rejects.toThrow();
  });
});

describe("extractPages", () => {
  it("keeps the requested pages in the requested order", async () => {
    const output = await extractPages(await createPdf(5), [5, 2]);
    expect(await widths(output)).toEqual([304, 301]);
  });

  it("requires a selection", async () => {
    expect(() => extractPages(new Uint8Array(), [])).toThrow("Select at least one page");
  });
});

describe("splitByRanges", () => {
  it("creates one PDF per range", async () => {
    const outputs = await splitByRanges(await createPdf(5), ["1-2", "4, 5"]);
    expect(outputs).toHaveLength(2);
    expect(await widths(outputs[0])).toEqual([300, 301]);
    expect(await widths(outputs[1])).toEqual([303, 304]);
  });

  it("validates ranges against the page count", async () => {
    await expect(splitByRanges(await createPdf(3), ["1-4"])).rejects.toThrow("exceeds");
    await expect(splitByRanges(await createPdf(3), [])).rejects.toThrow("at least one");
  });
});

describe("appendPdfs", () => {
  it("adds every page of the other PDFs after the base", async () => {
    const output = await appendPdfs(await createPdf(2), [
      await createPdf(1, 500),
      await createPdf(2, 600),
    ]);
    expect(await widths(output)).toEqual([300, 301, 500, 600, 601]);
    expect(await getPageCount(output)).toBe(5);
  });

  it("requires at least one other PDF", async () => {
    await expect(appendPdfs(await createPdf(1), [])).rejects.toThrow("at least one PDF");
  });
});
