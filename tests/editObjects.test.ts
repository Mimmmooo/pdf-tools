import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  boxAround,
  detectFont,
  resizeAnnotation,
  resizeHandles,
  translateAnnotation,
} from "../src/lib/annotations";
import type {
  EquationAnnotation,
  ImageAnnotation,
  TextEditAnnotation,
} from "../src/lib/annotations";
import { cleanFontName, isBoldName } from "../src/lib/convert/wordLayout";
import { pictureSize } from "../src/lib/insertPicture";
import { drawFormula } from "../src/lib/math/equation";
import { flattenPath, parseTransform } from "../src/lib/math/svgPath";
import { applyAnnotations } from "../src/lib/pdf/pdfAnnotations";

const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const picture: ImageAnnotation = {
  id: "p",
  page: 1,
  kind: "image",
  color: "#000000",
  box: [100, 100, 200, 150],
  src: PIXEL,
};

describe("moving and resizing", () => {
  it("leaves the original text covered when its replacement moves", () => {
    const edit = {
      id: "e",
      page: 1,
      kind: "textEdit",
      color: "#000000",
      cover: [10, 10, 60, 24],
      x: 10,
      baseline: 12,
      text: "new",
      fontSize: 12,
    } as unknown as TextEditAnnotation;
    const moved = translateAnnotation(edit, 100, 50);
    expect(moved.cover).toEqual([10, 10, 60, 24]);
    expect(moved).toMatchObject({ x: 110, baseline: 62 });
  });

  it("keeps the proportions of a picture dragged by a corner", () => {
    const { box } = resizeAnnotation(picture, { x: 1, y: 1 }, [300, 200]);
    expect(box[0]).toBeCloseTo(100);
    expect(box[1]).toBeCloseTo(100);
    expect((box[2] - box[0]) / (box[3] - box[1])).toBeCloseTo(2);
    expect(box[2]).toBeGreaterThan(200);
  });

  it("offers the two ends of a line as handles", () => {
    expect(
      resizeHandles({
        id: "l",
        page: 1,
        kind: "line",
        color: "#000000",
        width: 1,
        from: [0, 0],
        to: [9, 9],
      }),
    ).toEqual(["from", "to"]);
  });

  it("centres a new object and fits a large picture on the page", () => {
    expect(boxAround([50, 50], 20, 10)).toEqual([40, 45, 60, 55]);
    const [width, height] = pictureSize({ width: 4000, height: 2000 }, { width: 600, height: 800 });
    expect(width).toBeLessThanOrEqual(600);
    expect(width / height).toBeCloseTo(2);
  });
});

describe("formulas", () => {
  it("turns an SVG path into absolute commands", () => {
    expect(parseTransform("translate(5,6)")).toEqual([1, 0, 0, 1, 5, 6]);
    expect(flattenPath("M0 0h10v10z", [1, 0, 0, 1, 5, 0]).match(/[A-Z]/g)).toEqual([
      "M",
      "L",
      "L",
      "Z",
    ]);
  });

  it("draws a fraction taller than a plain letter", () => {
    const plain = drawFormula("x");
    const fraction = drawFormula("\\frac{a}{b}");
    expect(plain.path).toMatch(/^M/);
    expect(fraction.size[1]).toBeGreaterThan(plain.size[1]);
    expect(fraction.path).not.toMatch(/[a-z]|NaN/);
  });

  it("explains a formula that cannot be read", () => {
    expect(() => drawFormula("\\frac{a}{")).toThrow();
  });
});

describe("saving inserted objects", () => {
  it("writes pictures and equations into the page", async () => {
    const source = await PDFDocument.create();
    source.addPage([600, 800]);
    const bytes = await source.save();
    const { path, size } = drawFormula("E = mc^2");
    const equation: EquationAnnotation = {
      id: "q",
      page: 1,
      kind: "equation",
      color: "#000000",
      box: [50, 50, 150, 80],
      tex: "E = mc^2",
      path,
      size,
    };
    const saved = await applyAnnotations(bytes, [picture, equation]);
    expect(saved.length).toBeGreaterThan(bytes.length);
    expect((await PDFDocument.load(saved)).getPageCount()).toBe(1);
  });
});

describe("fonts of TeX documents", () => {
  it("sees which of the Nimbus fonts are bold and what they stand for", () => {
    const heading = "AECCXO+NimbusRomNo9L-Medi";
    expect(detectFont(heading, "serif")).toEqual({ family: "serif", bold: true, italic: false });
    expect(detectFont("NimbusRomNo9L-ReguItal", "serif")).toMatchObject({
      bold: false,
      italic: true,
    });
    expect(isBoldName(heading)).toBe(true);
    expect(cleanFontName(heading, "serif")).toBe("Times New Roman");
  });
});
