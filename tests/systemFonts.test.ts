import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { cssFontStack, fontFileKey, textFormat } from "../src/lib/annotations";
import type { TextAnnotation, TextEditAnnotation } from "../src/lib/annotations";
import { applyAnnotations } from "../src/lib/pdf/pdfAnnotations";
import { fontFamilies, matchInstalledFamily, pickFace } from "../src/lib/systemFonts";
import type { SystemFontFace } from "../src/lib/systemFonts";

const face = (
  family: string,
  style: string,
  weight: number,
  italic = false,
  postscript = "",
): SystemFontFace => ({
  family,
  style,
  postscript,
  path: `/fonts/${family}-${style}.ttf`,
  index: 0,
  weight,
  italic,
  cff: false,
});

const FACES = [
  face("Georgia", "Regular", 400, false, "Georgia"),
  face("Georgia", "Bold", 700, false, "Georgia-Bold"),
  face("Georgia", "Italic", 400, true, "Georgia-Italic"),
  face("Helvetica", "Light", 300),
  face("Helvetica", "Regular", 400, false, "Helvetica"),
  face("Helvetica", "Bold", 700),
  face("Arial", "Regular", 400, false, "ArialMT"),
  face("Times New Roman", "Regular", 400, false, "TimesNewRomanPSMT"),
  face("Avenir Next", "Bold", 700),
  face("Avenir Next", "Condensed Bold", 700),
];

describe("installed fonts", () => {
  it("lists each family once, sorted", () => {
    expect(fontFamilies(FACES)).toEqual([
      "Arial",
      "Avenir Next",
      "Georgia",
      "Helvetica",
      "Times New Roman",
    ]);
  });

  it("picks the face closest to the wanted style", () => {
    expect(pickFace(FACES, "Georgia", true, false)?.style).toBe("Bold");
    expect(pickFace(FACES, "georgia", false, true)?.style).toBe("Italic");
    expect(pickFace(FACES, "Helvetica", false, false)?.style).toBe("Regular");
    // No bold italic face: keeping the slant matters more than the weight.
    expect(pickFace(FACES, "Georgia", true, true)?.style).toBe("Italic");
    expect(pickFace(FACES, "Avenir Next", true, false)?.style).toBe("Bold");
    expect(pickFace(FACES, "Missing", false, false)).toBeUndefined();
  });

  it("finds the installed family a PDF font name refers to", () => {
    expect(matchInstalledFamily(FACES, "ABCDEF+Georgia-Bold")).toBe("Georgia");
    expect(matchInstalledFamily(FACES, "TimesNewRomanPSMT")).toBe("Times New Roman");
    expect(matchInstalledFamily(FACES, "BAAAAA+LiberationSans-Bold")).toBe("Arial");
    expect(matchInstalledFamily(FACES, "CAAAAA+AvenirNext-Bold")).toBe("Avenir Next");
    expect(matchInstalledFamily(FACES, "XYZABC+Calibri")).toBeNull();
    expect(matchInstalledFamily([], "Georgia")).toBeNull();
    expect(matchInstalledFamily(FACES, undefined)).toBeNull();
  });

  it("puts the installed font first in CSS, then the standard one and the Bangla font", () => {
    expect(cssFontStack({ font: "serif", fontFace: "Georgia" })).toBe(
      '"Georgia", "Times New Roman", Times, "Noto Serif Bengali", "Noto Serif", "Noto Sans Math", serif',
    );
    expect(cssFontStack({ font: "sans" })).toBe(
      'Helvetica, Arial, "Noto Sans Bengali", "Noto Sans", "Noto Sans Math", sans-serif',
    );
  });
});

/** One of the app's own fonts, so these tests run the same on every system. */
const ARIMO = new URL("../src-tauri/fonts/Arimo/Arimo-Regular.ttf", import.meta.url);

describe("saving with an installed font", () => {
  const files = () => ({
    [fontFileKey("Arimo", false, false)]: {
      bytes: new Uint8Array(readFileSync(ARIMO)),
      subset: true,
    },
  });

  async function fontNames(bytes: Uint8Array): Promise<string[]> {
    const document = await PDFDocument.load(bytes);
    const names: string[] = [];
    document.context.enumerateIndirectObjects().forEach(([, object]) => {
      const match = /\/BaseFont \/([A-Za-z+-]+)/.exec(String(object));
      if (match) names.push(match[1]);
    });
    return names;
  }

  async function blank(): Promise<Uint8Array> {
    const document = await PDFDocument.create();
    document.addPage([400, 300]);
    return document.save();
  }

  it("embeds the font for text boxes and replaced text", async () => {
    const box: TextAnnotation = {
      id: "t",
      page: 1,
      kind: "text",
      color: "#111111",
      x: 40,
      y: 250,
      fontSize: 14,
      text: "Hello",
      width: 40,
      fontFace: "Arimo",
    };
    const edit: TextEditAnnotation = {
      id: "e",
      page: 1,
      kind: "textEdit",
      color: "#000000",
      cover: [50, 95, 150, 115],
      x: 51,
      baseline: 100,
      fontSize: 12,
      font: "sans",
      fontFace: "Arimo",
      text: "Replaced",
    };
    expect(textFormat(box).fontFace).toBe("Arimo");
    const names = await fontNames(await applyAnnotations(await blank(), [box, edit], files()));
    expect(names.some((name) => /Arimo/.test(name))).toBe(true);
    expect(names).not.toContain("Helvetica");
  });

  it("adds another font only for letters the chosen one lacks", async () => {
    const box: TextAnnotation = {
      id: "t",
      page: 1,
      kind: "text",
      color: "#111111",
      x: 40,
      y: 250,
      fontSize: 14,
      text: "Two\nlines",
      width: 40,
      fontFace: "Chosen",
    };
    const math = new URL(
      "../src-tauri/fonts/NotoSansMath/NotoSansMath-Regular.ttf",
      import.meta.url,
    );
    const only = (url: URL) => ({
      [fontFileKey("Chosen", false, false)]: {
        bytes: new Uint8Array(readFileSync(url)),
        subset: true,
      },
    });
    const complete = await fontNames(await applyAnnotations(await blank(), [box], only(ARIMO)));
    expect(complete).not.toContain("Helvetica");
    const accented = { ...box, text: "Café" };
    const lacking = await fontNames(await applyAnnotations(await blank(), [accented], only(math)));
    expect(lacking).toContain("Helvetica");
  });

  it("falls back to the standard font when the file is missing", async () => {
    const box: TextAnnotation = {
      id: "t",
      page: 1,
      kind: "text",
      color: "#111111",
      x: 40,
      y: 250,
      fontSize: 14,
      text: "Hello",
      width: 40,
      font: "serif",
      fontFace: "Some Font",
    };
    const names = await fontNames(await applyAnnotations(await blank(), [box]));
    expect(names).toContain("Times-Roman");
  });
});
