import { PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { detectFont, fitScale, lineBaseline, textFormat } from "../src/lib/annotations";
import type { TextAnnotation, TextEditAnnotation } from "../src/lib/annotations";
import { isPlainBackground, paintOutText, sampleTextColors } from "../src/lib/pageColors";
import { applyAnnotations } from "../src/lib/pdf/pdfAnnotations";
import { applyTextCase, textChanges } from "../src/components/editor/tools";
import { markDecorations } from "../src/lib/convert/wordLayout";
import type { StyledPiece } from "../src/lib/convert/wordLayout";

/** A 1 × 1 PNG. */
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";

async function blankPdf(): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  document.addPage([400, 300]);
  return document.save();
}

/** Every decoded stream of the document (page content and annotation appearances). */
async function allStreams(bytes: Uint8Array): Promise<string> {
  const document = await PDFDocument.load(bytes);
  const parts: string[] = [];
  document.context.enumerateIndirectObjects().forEach(([, object]) => {
    if (object instanceof PDFRawStream) {
      try {
        parts.push(new TextDecoder().decode(decodePDFRawStream(object).decode()));
      } catch {
        // Pictures and fonts are not text.
      }
    }
  });
  return parts.join("\n");
}

/** RGBA pixels from a function of (x, y). */
function pixels(width: number, height: number, color: (x: number, y: number) => number[]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      data.set([...color(x, y), 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

const edit = (extra: Partial<TextEditAnnotation> = {}): TextEditAnnotation => ({
  id: "e",
  page: 1,
  kind: "textEdit",
  color: "#000000",
  cover: [50, 95, 150, 115],
  x: 51,
  baseline: 100,
  fontSize: 12,
  font: "sans",
  text: "Hello world",
  ...extra,
});

describe("replaced text matches the page", () => {
  it("takes the text colour from the darkest letters, not their soft edges", () => {
    // White page, black letters with a wide grey anti-aliased fringe.
    const area = pixels(30, 12, (x, y) => {
      if (y < 2 || y > 9 || x < 3 || x > 26) return [255, 255, 255];
      return x % 4 === 0 ? [20, 20, 20] : [150, 150, 150];
    });
    expect(sampleTextColors(area).text).toBe("#141414");
  });

  it("tells a plain background from a gradient", () => {
    const plain = pixels(20, 10, () => [240, 240, 255]);
    expect(isPlainBackground(plain, "#f0f0ff")).toBe(true);
    const gradient = pixels(20, 10, (x) => [x * 12, 40, 200 - x * 8]);
    expect(isPlainBackground(gradient, sampleTextColors(gradient).background)).toBe(false);
  });

  it("paints text out of a gradient by blending the rows above and below it", () => {
    // Vertical gradient from red (top) to blue (bottom) with black "letters" in the middle.
    const area = pixels(10, 11, (x, y) =>
      y > 2 && y < 8 && x > 2 && x < 7 ? [0, 0, 0] : [255 - y * 25, 0, y * 25],
    );
    const out = paintOutText(area);
    const at = (x: number, y: number) =>
      Array.from(out.slice((y * 10 + x) * 4, (y * 10 + x) * 4 + 3));
    expect(at(5, 0)).toEqual([255, 0, 0]);
    expect(at(5, 10)).toEqual([5, 0, 250]);
    // The middle is half way between, not black.
    expect(at(5, 5)[0]).toBeGreaterThan(120);
    expect(at(5, 5)[2]).toBeGreaterThan(120);
  });

  it("recognises the fonts LibreOffice uses for Office documents", () => {
    expect(detectFont("BAAAAA+Carlito", undefined).family).toBe("sans");
    expect(detectFont("CAAAAA+Caladea-Bold", undefined)).toEqual({
      family: "serif",
      bold: true,
      italic: false,
    });
    expect(detectFont("DAAAAA+Aptos", "serif").family).toBe("sans");
  });

  it("fits a stand-in font to the original width within limits", () => {
    expect(fitScale(undefined, 50)).toBe(1);
    expect(fitScale(45, 50)).toBeCloseTo(0.9);
    expect(fitScale(10, 50)).toBe(0.7);
    expect(fitScale(100, 50)).toBe(1.3);
  });

  it("saves a painted cover, letter spacing and the width fit", async () => {
    const output = await applyAnnotations(await blankPdf(), [
      edit({ coverImage: PNG, letterSpacing: 1, fitWidth: 55, originalText: "Hello world" }),
    ]);
    const content = await allStreams(output);
    expect(content).toMatch(/\/Image-\d+ Do/);
    expect(content).toContain("1 Tc");
    expect(content).toMatch(/\d+(\.\d+)? Tz/);
    // No flat white box when there is a painted cover.
    expect(content).not.toMatch(/1 1 1 rg\s/);
  });

  it("keeps a flat cover box when there is no picture", async () => {
    const output = await applyAnnotations(await blankPdf(), [edit({ background: "#ffffff" })]);
    const content = await allStreams(output);
    expect(content).not.toContain(" Do");
    expect(content).not.toContain(" Tz");
  });
});

describe("more text formatting", () => {
  const box: TextAnnotation = {
    id: "t",
    page: 1,
    kind: "text",
    color: "#111111",
    x: 40,
    y: 250,
    fontSize: 10,
    text: "One\nTwo",
    width: 30,
  };

  it("uses the line spacing and letter spacing of text boxes", async () => {
    expect(textFormat(box)).toMatchObject({ lineHeight: 1.2, letterSpacing: 0 });
    expect(lineBaseline(250, 10, 1, 2)).toBeCloseTo(250 - 10 * (0.9 + 2));
    const output = await applyAnnotations(await blankPdf(), [
      { ...box, lineHeight: 2, letterSpacing: 0.5 },
    ]);
    const content = await allStreams(output);
    expect(content).toContain("0.5 Tc");
    // Second line sits two font sizes below the first: 241 and 221.
    expect(content).toContain("1 0 0 1 40 241 Tm");
    expect(content).toContain("1 0 0 1 40 221 Tm");
  });

  it("passes spacing changes on to text", () => {
    expect(textChanges(box, { lineHeight: 1.5, letterSpacing: 2, width: 3 })).toEqual({
      lineHeight: 1.5,
      letterSpacing: 2,
    });
  });

  it("changes letter case", () => {
    expect(applyTextCase("hello World", "upper")).toBe("HELLO WORLD");
    expect(applyTextCase("Hello World", "lower")).toBe("hello world");
    expect(applyTextCase("the QUICK brown-fox", "title")).toBe("The Quick Brown-Fox");
    expect(applyTextCase("first ONE. second one", "sentence")).toBe("First one. Second one");
  });
});

describe("PDF to Word underline and strikethrough", () => {
  const piece = (text: string, x: number, width: number): StyledPiece => ({
    text,
    x,
    y: 700,
    width,
    size: 12,
    font: "Arial",
    bold: false,
    italic: false,
  });

  it("finds bars under and through text", () => {
    const pieces = [piece("under", 72, 40), piece("struck", 120, 40), piece("plain", 170, 40)];
    markDecorations(pieces, [
      { x: 72, y: 698, width: 40, height: 0.6, color: "#000000" },
      { x: 120, y: 703.5, width: 40, height: 0.6, color: "#000000" },
    ]);
    expect(pieces.map((p) => [Boolean(p.underline), Boolean(p.strike)])).toEqual([
      [true, false],
      [false, true],
      [false, false],
    ]);
  });

  it("ignores lines far from the text and short ones", () => {
    const pieces = [piece("text", 72, 40)];
    markDecorations(pieces, [
      { x: 72, y: 680, width: 40, height: 0.6, color: "#000000" },
      { x: 72, y: 698, width: 10, height: 0.6, color: "#000000" },
    ]);
    expect(pieces[0].underline).toBeUndefined();
  });
});
