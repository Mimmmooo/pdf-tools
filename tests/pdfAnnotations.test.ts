import { describe, expect, it } from "vitest";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, StandardFonts } from "pdf-lib";
import type { Annotation } from "../src/lib/annotations";
import { applyAnnotations, encodableText } from "../src/lib/pdf/pdfAnnotations";

async function createPdf(pageCount = 2): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  for (let page = 0; page < pageCount; page += 1) {
    document.addPage([600, 800]).drawText("Original wording", { x: 72, y: 700, size: 12 });
  }
  return document.save();
}

async function annotationDicts(bytes: Uint8Array, pageIndex: number): Promise<PDFDict[]> {
  const document = await PDFDocument.load(bytes);
  const page = document.getPage(pageIndex);
  const annots = page.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
  if (!annots) return [];
  return annots.asArray().map((ref) => document.context.lookup(ref, PDFDict));
}

const subtype = (dict: PDFDict) => dict.get(PDFName.of("Subtype"))?.toString();

const sample: Annotation[] = [
  { id: "h", page: 1, kind: "highlight", color: "#ffd400", rects: [[50, 700, 200, 712]] },
  { id: "u", page: 1, kind: "underline", color: "#1f6feb", rects: [[50, 680, 150, 692]] },
  { id: "s", page: 1, kind: "strikeout", color: "#e5484d", rects: [[50, 660, 150, 672]] },
  {
    id: "i",
    page: 1,
    kind: "ink",
    color: "#e5484d",
    width: 2,
    strokes: [[10, 10, 20, 30, 40, 35]],
  },
  {
    id: "r",
    page: 1,
    kind: "rectangle",
    color: "#000000",
    width: 2,
    from: [100, 100],
    to: [200, 50],
  },
  {
    id: "e",
    page: 1,
    kind: "ellipse",
    color: "#000000",
    width: 2,
    from: [100, 300],
    to: [200, 250],
  },
  { id: "l", page: 1, kind: "line", color: "#000000", width: 1, from: [10, 400], to: [100, 420] },
  { id: "a", page: 2, kind: "arrow", color: "#000000", width: 3, from: [10, 400], to: [100, 420] },
  {
    id: "t",
    page: 2,
    kind: "text",
    color: "#111111",
    x: 72,
    y: 720,
    fontSize: 14,
    text: "Hello\nworld",
    width: 40,
  },
  { id: "n", page: 2, kind: "note", color: "#ffd400", x: 300, y: 500, text: "Check this" },
];

describe("applyAnnotations", () => {
  it("returns the original bytes when there is nothing to write", async () => {
    const source = await createPdf();
    expect(await applyAnnotations(source, [])).toBe(source);
  });

  it("writes standard PDF annotations with appearance streams", async () => {
    const output = await applyAnnotations(await createPdf(), sample);
    const first = await annotationDicts(output, 0);
    const second = await annotationDicts(output, 1);
    expect(first.map(subtype)).toEqual([
      "/Highlight",
      "/Underline",
      "/StrikeOut",
      "/Ink",
      "/Square",
      "/Circle",
      "/Line",
    ]);
    expect(second.map(subtype)).toEqual(["/Line", "/FreeText", "/Text"]);
    for (const dict of [...first, ...second]) {
      const appearance = dict.lookup(PDFName.of("AP"), PDFDict);
      expect(appearance.get(PDFName.of("N"))).toBeDefined();
    }
    const quads = first[0].lookup(PDFName.of("QuadPoints"), PDFArray);
    expect(quads.asArray().map((value) => (value as PDFNumber).asNumber())).toEqual([
      50, 712, 200, 712, 50, 700, 200, 700,
    ]);
    const arrowEnds = second[0].lookup(PDFName.of("LE"), PDFArray);
    expect(arrowEnds.asArray().map(String)).toEqual(["/None", "/OpenArrow"]);
  });

  it("draws text edits into the page content instead of adding annotations", async () => {
    const output = await applyAnnotations(await createPdf(1), [
      {
        id: "x",
        page: 1,
        kind: "textEdit",
        color: "#000000",
        cover: [70, 695, 200, 712],
        x: 72,
        baseline: 700,
        fontSize: 12,
        font: "serif",
        text: "New wording",
      },
    ]);
    expect(await annotationDicts(output, 0)).toHaveLength(0);
    const document = await PDFDocument.load(output);
    const contents = document.getPage(0).node.Contents();
    expect(contents).toBeInstanceOf(PDFArray);
    // Original content wrapped in q/Q, plus the new drawing.
    expect((contents as PDFArray).size()).toBeGreaterThanOrEqual(3);
  });

  it("keeps the page count and rejects annotations on missing pages", async () => {
    const output = await applyAnnotations(await createPdf(2), sample.slice(0, 2));
    expect((await PDFDocument.load(output)).getPageCount()).toBe(2);
    await expect(applyAnnotations(await createPdf(1), [{ ...sample[9], page: 3 }])).rejects.toThrow(
      "Page 3",
    );
  });

  it("replaces characters the standard fonts cannot draw", async () => {
    const document = await PDFDocument.create();
    const font = await document.embedFont(StandardFonts.Helvetica);
    expect(encodableText(font, "Café ঘর")).toBe("Café ??");
    const output = await applyAnnotations(await createPdf(1), [
      { ...sample[8], page: 1, text: "বাংলা text" },
    ]);
    expect((await annotationDicts(output, 0)).map(subtype)).toEqual(["/FreeText"]);
  });
});
