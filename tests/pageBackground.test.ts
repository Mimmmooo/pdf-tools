import { PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import { coverPicture, savedCover } from "../src/lib/annotations";
import type { TextEditAnnotation } from "../src/lib/annotations";
import { mainColor } from "../src/lib/pageColors";
import { applyAnnotations } from "../src/lib/pdf/pdfAnnotations";
import { textChanges } from "../src/components/editor/tools";

vi.mock("../src/lib/pdfjs", () => ({ pdfjsLib: {} }));
const { changedParts, hasLineOver, lineOfLetter, paintOutLetters, withCopies, withoutGlyphs } =
  await import("../src/lib/pageBackground");

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";

function pixels(width: number, height: number, color: (x: number, y: number) => number[]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) data.set([...color(x, y), 255], (y * width + x) * 4);
  }
  return { data, width, height };
}

const line = (text: string, x: number, width: number, baseline = 100) => ({
  text,
  x,
  width,
  baseline,
  fontSize: 10,
  box: [x - 1, baseline - 3, x + width + 1, baseline + 10] as [number, number, number, number],
});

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
  text: "Hello",
  background: "#ffeeaa",
  pageColor: "#ffeeaa",
  coverImage: PNG,
  coverParts: [[52, 98, 60, 110]],
  ...extra,
});

async function pageContent(annotation: TextEditAnnotation) {
  const blank = await PDFDocument.create();
  blank.addPage([400, 300]);
  const saved = await PDFDocument.load(await applyAnnotations(await blank.save(), [annotation]));
  return saved.context
    .enumerateIndirectObjects()
    .flatMap(([, object]) => {
      if (!(object instanceof PDFRawStream) || object.dict.toString().includes("/Image")) return [];
      return [new TextDecoder().decode(decodePDFRawStream(object).decode())];
    })
    .join("\n");
}

describe("the page behind edited text", () => {
  it("takes letters out of a drawing step and keeps the others in place", () => {
    const state = {
      fontSize: 10,
      fontMatrix: [0.001, 0, 0, 0.001, 0, 0],
      charSpacing: 1,
      wordSpacing: 2,
      fontDirection: 1,
      textHScale: 1,
    };
    const a = { width: 500 };
    const space = { width: 250, isSpace: true };
    const starts: number[] = [];
    const kept = withoutGlyphs([a, space, -100, a], state, (along) => {
      starts.push(along);
      return along < 10;
    });
    // 5 + 1, then 2.5 + 1 + 2, then 1 for the move of -100.
    expect(starts).toEqual([0, 6, 12.5]);
    expect(kept).toEqual([-600, -550, -100, a]);
  });

  it("knows which line a letter belongs to", () => {
    const left = line("One", 10, 20);
    const right = line("Two", 29.9, 20);
    const below = line("Three", 10, 40, 89);
    const lines = [left, right, below];
    expect(lineOfLetter([10, 100], lines)).toBe(left);
    expect(lineOfLetter([29.9, 100], lines)).toBe(right);
    expect(lineOfLetter([12, 89], lines)).toBe(below);
    expect(lineOfLetter([12, 95], lines)).toBeUndefined();
    expect(lineOfLetter([80, 100], lines)).toBeUndefined();
  });

  it("takes the copies that PDFs draw for bold text and shadows along", () => {
    const own = line("Title", 10, 30);
    const shadow = line("Title", 10.5, 30, 99.5);
    const other = line("Title", 60, 30);
    expect(withCopies(own, [own, shadow, other])).toEqual([own, shadow]);
  });

  it("knows old text that an edit was written over", () => {
    const old = line("Old words", 10, 60);
    const beside = line("Beside", 75, 30);
    const edited = line("New", 10, 20);
    const lines = [old, beside, edited];
    expect(hasLineOver(old, lines)).toBe(true);
    expect(hasLineOver(beside, lines)).toBe(false);
    expect(hasLineOver(edited, lines)).toBe(false);
  });

  it("finds the places of the letters", () => {
    const page = pixels(20, 10, () => [200, 220, 240]);
    const letters = pixels(20, 10, (x, y) =>
      y >= 3 && y <= 6 && (x === 4 || x === 5 || x === 14) ? [0, 0, 0] : [200, 220, 240],
    );
    expect(changedParts(letters, page, 1)).toEqual([
      [3, 2, 7, 8],
      [13, 2, 16, 8],
    ]);
    expect(changedParts(page, page, 1)).toEqual([]);
  });

  it("names the colour of a cell, not of the lines around it", () => {
    const cell = pixels(40, 20, (_, y) => (y < 2 || y > 17 ? [20, 20, 20] : [230, 240, 255]));
    expect(mainColor(cell)).toBe("#e6f0ff");
  });

  it("paints letters out of a picture and leaves the rest of it as it is", () => {
    const paper = (x: number) => [250 - x, 240, 220];
    const isLetter = (x: number, y: number) => x >= 8 && x <= 11 && y >= 4 && y <= 12;
    const scan = pixels(30, 20, (x, y) => (isLetter(x, y) ? [20, 20, 20] : paper(x)));
    const out = paintOutLetters(scan);
    for (let y = 0; y < 20; y += 1) {
      for (let x = 0; x < 30; x += 1) {
        const at = (y * 30 + x) * 4;
        const away = Math.max(...paper(x).map((value, c) => Math.abs(out[at + c] - value)));
        expect(away).toBeLessThanOrEqual(isLetter(x, y) ? 4 : 3);
      }
    }
  });
});

describe("hiding the old text", () => {
  it("draws the page's own picture only where the letters stood", async () => {
    const content = await pageContent(edit());
    expect(content).toMatch(/52 98 8 12 re\s+W\s+n/);
    expect(content).toContain("Do");
    expect(content).not.toMatch(/1 0\.93\d* 0\.66\d* rg/);
  });

  it("gives way to a fill the user picks, and comes back without one", () => {
    const filled = { ...edit(), ...textChanges(edit(), { background: "#00ff00" }) };
    expect(coverPicture(filled)).toBeNull();
    expect(savedCover(filled)).toEqual({ background: "#00ff00" });
    const cleared = { ...filled, ...textChanges(filled, { background: null }) };
    expect(coverPicture(cleared)?.image).toBe(PNG);
  });

  it("saves the page without its highlights, which are drawn over it again", () => {
    const saved = { background: "#ffffff" };
    expect(savedCover(edit({ savedCover: saved }))).toEqual(saved);
    expect(savedCover(edit({ savedCover: saved, background: "#00ff00" }))).toEqual({
      background: "#00ff00",
    });
  });
});
