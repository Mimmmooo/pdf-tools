import { describe, expect, it } from "vitest";
import { PDFDocument, PDFRawStream, StandardFonts, decodePDFRawStream } from "pdf-lib";
import { detectFont, textFormat } from "../src/lib/annotations";
import type { TextAnnotation, TextEditAnnotation } from "../src/lib/annotations";
import { inkReach, sampleTextColors } from "../src/lib/pageColors";
import {
  alignOffset,
  applyAnnotations,
  decorationLines,
  standardFontName,
} from "../src/lib/pdf/pdfAnnotations";

async function blankPdf(): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  document.addPage([400, 300]);
  return document.save();
}

/** All decoded content-stream text of page 1. */
async function pageContent(bytes: Uint8Array): Promise<string> {
  const document = await PDFDocument.load(bytes);
  const contents = document.getPage(0).node.Contents();
  const refs = contents && "asArray" in contents ? contents.asArray() : [contents];
  return refs
    .map((ref) => document.context.lookup(ref as never))
    .filter((stream): stream is PDFRawStream => stream instanceof PDFRawStream)
    .map((stream) => new TextDecoder().decode(decodePDFRawStream(stream).decode()))
    .join("\n");
}

/** Names of the standard fonts embedded in the document. */
async function pageFonts(bytes: Uint8Array): Promise<string[]> {
  const document = await PDFDocument.load(bytes);
  const names: string[] = [];
  document.context.enumerateIndirectObjects().forEach(([, object]) => {
    const text = String(object);
    const match = /\/BaseFont \/([A-Za-z-]+)/.exec(text);
    if (match) names.push(match[1]);
  });
  return names;
}

describe("detectFont", () => {
  it("reads the family and style from embedded font names", () => {
    expect(detectFont("ABCDEF+Georgia-BoldItalic", "serif")).toEqual({
      family: "serif",
      bold: true,
      italic: true,
    });
    expect(detectFont("BAAAAA+LiberationSans-Bold", "sans-serif")).toEqual({
      family: "sans",
      bold: true,
      italic: false,
    });
    expect(detectFont("Courier-Oblique", undefined)).toEqual({
      family: "mono",
      bold: false,
      italic: true,
    });
    expect(detectFont("CDEFGH+Calibri", "serif").family).toBe("sans");
  });

  it("falls back to the generic family and pdf.js style flags", () => {
    expect(detectFont(undefined, "monospace")).toEqual({
      family: "mono",
      bold: false,
      italic: false,
    });
    expect(detectFont("F1", "serif", { black: true }).bold).toBe(true);
  });
});

describe("sampleTextColors", () => {
  it("finds a coloured background and the text colour on it", () => {
    const width = 20;
    const height = 10;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = (y * width + x) * 4;
        // Pink page with dark red "text" in the middle.
        const ink = x > 4 && x < 15 && y > 2 && y < 7;
        data.set(ink ? [140, 20, 30, 255] : [244, 214, 212, 255], index);
      }
    }
    expect(sampleTextColors({ data, width, height })).toEqual({
      background: "#f4d6d4",
      text: "#8c141e",
    });
  });

  it("assumes black text when the area is blank", () => {
    const data = new Uint8ClampedArray(4 * 4 * 4).fill(255);
    expect(sampleTextColors({ data, width: 4, height: 4 })).toEqual({
      background: "#ffffff",
      text: "#000000",
    });
  });
});

describe("text formatting helpers", () => {
  it("picks the standard font for each family and style", () => {
    expect(standardFontName("serif", true, true)).toBe(StandardFonts.TimesRomanBoldItalic);
    expect(standardFontName("sans", false, true)).toBe(StandardFonts.HelveticaOblique);
    expect(standardFontName("mono", true)).toBe(StandardFonts.CourierBold);
  });

  it("places underline below and strikethrough through the baseline", () => {
    const [underline, strike] = decorationLines({ underline: true, strike: true }, 10, 100, 50, 20);
    expect(underline[2]).toBeLessThan(100);
    expect(strike[2]).toBeGreaterThan(100);
    expect(underline.slice(0, 2)).toEqual([10, 60]);
  });

  it("aligns lines inside the box", () => {
    expect(alignOffset("left", 100, 40)).toBe(0);
    expect(alignOffset("center", 100, 40)).toBe(30);
    expect(alignOffset("right", 100, 40)).toBe(60);
  });

  it("fills in defaults for older annotations", () => {
    const edit = {
      id: "a",
      page: 1,
      kind: "textEdit",
      color: "#000000",
      cover: [0, 0, 1, 1],
      x: 0,
      baseline: 0,
      fontSize: 12,
      font: "serif",
      text: "x",
    } satisfies TextEditAnnotation;
    expect(textFormat(edit)).toMatchObject({ font: "serif", bold: false, background: "#ffffff" });
  });
});

describe("saving formatted text", () => {
  it("covers replaced text with the page colour and keeps its style", async () => {
    const edit: TextEditAnnotation = {
      id: "e",
      page: 1,
      kind: "textEdit",
      color: "#333333",
      background: "#f4d6d4",
      cover: [50, 195, 200, 215],
      x: 52,
      baseline: 200,
      fontSize: 14,
      font: "serif",
      bold: true,
      underline: true,
      text: "Sample Name",
    };
    const output = await applyAnnotations(await blankPdf(), [edit]);
    const content = await pageContent(output);
    // Cover rectangle in pink (0.957 0.839 0.831), not white.
    expect(content).toMatch(/0\.95\d+ 0\.83\d+ 0\.83\d+ rg/);
    expect(content).not.toContain("1 1 1 rg");
    expect(await pageFonts(output)).toContain("Times-Bold");
  });

  it("draws text boxes with their font, fill and alignment", async () => {
    const text: TextAnnotation = {
      id: "t",
      page: 1,
      kind: "text",
      color: "#111111",
      x: 40,
      y: 250,
      fontSize: 12,
      text: "Centred\nnote",
      width: 50,
      font: "mono",
      italic: true,
      align: "center",
      background: "#fff3a3",
    };
    const output = await applyAnnotations(await blankPdf(), [text]);
    expect(await pageFonts(output)).toContain("Courier-Oblique");
  });
});

describe("inkReach", () => {
  const area = (columns: string) => {
    // One row per pixel row (3 rows), a column is ink ("#") or white (".").
    const width = columns.length;
    const data = new Uint8ClampedArray(width * 3 * 4).fill(255);
    for (let y = 0; y < 3; y++) {
      [...columns].forEach((column, x) => {
        if (column === "#") data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
      });
    }
    return { data, width, height: 3 };
  };

  it("follows letters past the edge and stops at a word gap", () => {
    expect(inkReach(area("##.#.....###"), "#ffffff", 3)).toBe(4);
    expect(inkReach(area("....##"), "#ffffff", 3)).toBe(0);
    expect(inkReach(area("######"), "#ffffff", 3)).toBe(6);
  });
});
