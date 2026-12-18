import { describe, expect, it } from "vitest";
import { PDFArray, PDFDocument, PDFRawStream, PDFRef, decodePDFRawStream, degrees } from "pdf-lib";
import {
  createBlankPdf,
  edgePlacement,
  insertBlankPages,
  stampPages,
  stampText,
} from "../src/lib/pdf/pdfCreate";
import { DEFAULT_STAMP } from "../src/lib/pdf/pdfCreate";

const sizes = async (bytes: Uint8Array) =>
  (await PDFDocument.load(bytes))
    .getPages()
    .map((page) => [Math.round(page.getWidth()), Math.round(page.getHeight())]);

describe("create PDF", () => {
  it("makes blank PDFs in the chosen size and orientation", async () => {
    expect(
      await sizes(await createBlankPdf({ pageSize: "a4", orientation: "portrait", pageCount: 2 })),
    ).toEqual([
      [595, 842],
      [595, 842],
    ]);
    expect(
      await sizes(
        await createBlankPdf({ pageSize: "letter", orientation: "landscape", pageCount: 1 }),
      ),
    ).toEqual([[792, 612]]);
    await expect(
      createBlankPdf({ pageSize: "a4", orientation: "portrait", pageCount: 0 }),
    ).rejects.toThrow("between 1");
  });

  it("inserts blank pages that match their neighbour", async () => {
    const source = await PDFDocument.create();
    source.addPage([300, 400]);
    source.addPage([500, 600]);
    const bytes = await insertBlankPages(await source.save(), 1, 2);
    expect(await sizes(bytes)).toEqual([
      [300, 400],
      [300, 400],
      [300, 400],
      [500, 600],
    ]);
    expect(await sizes(await insertBlankPages(bytes, 4, 1))).toHaveLength(5);
    await expect(insertBlankPages(bytes, 9, 1)).rejects.toThrow("inserted from 1");
  });

  it("fills in stamp text and places it at the edges", () => {
    const date = new Date("2026-12-14T10:00:00Z");
    expect(stampText("Page {n} of {total} · {date}", 3, 9, date)).toBe("Page 3 of 9 · 2026-12-14");
    expect(edgePlacement("bottom-center", 600, 800, 100, 10, 30)).toEqual({ x: 250, y: 30 });
    expect(edgePlacement("top-right", 600, 800, 100, 10, 30)).toEqual({ x: 470, y: 762 });
  });

  it("writes page numbers in a light colour on dark pages", async () => {
    const source = await PDFDocument.create();
    source.addPage([300, 300]);
    source.addPage([300, 300]);
    const output = await stampPages(await source.save(), {
      ...DEFAULT_STAMP,
      pageNumbers: { position: "bottom-center", format: "{n}", start: 1 },
      header: { text: "Top", align: "left" },
      darkEdges: { 2: { top: false, bottom: true } },
    });
    const document = await PDFDocument.load(output);
    const content = (index: number) => {
      const contents = document.getPage(index).node.Contents();
      const streams = contents instanceof PDFArray ? contents.asArray() : [contents];
      return streams
        .map((item) => {
          const stream = (
            item instanceof PDFRef ? document.context.lookup(item) : item
          ) as PDFRawStream;
          return new TextDecoder().decode(decodePDFRawStream(stream).decode());
        })
        .join("\n");
    };
    // #333333 is 0.2 grey; #e8e8e8 is 0.9098.
    expect(content(0)).not.toContain("0.9098");
    expect(content(1)).toContain("0.9098");
    // The header at the white top edge keeps the normal colour.
    expect(content(1)).toContain("0.2 0.2 0.2 rg");
  });

  it("stamps the chosen pages and keeps the page count", async () => {
    const source = await PDFDocument.create();
    for (let index = 0; index < 3; index += 1) source.addPage([595, 842]);
    source.getPage(2).setRotation(degrees(90));
    const output = await stampPages(await source.save(), {
      ...DEFAULT_STAMP,
      pages: "2-3",
      pageNumbers: { position: "bottom-center", format: "Page {n} of {total}", start: 1 },
      header: { text: "Quarterly report", align: "left" },
      watermark: { text: "DRAFT", opacity: 0.2, color: "#e5484d", size: 72, angle: 45 },
    });
    const document = await PDFDocument.load(output);
    expect(document.getPageCount()).toBe(3);
    await expect(stampPages(await source.save(), DEFAULT_STAMP)).rejects.toThrow(
      "Choose page numbers",
    );
    await expect(
      stampPages(await source.save(), {
        ...DEFAULT_STAMP,
        pages: "7",
        header: { text: "x", align: "left" },
      }),
    ).rejects.toThrow();
  });
});
