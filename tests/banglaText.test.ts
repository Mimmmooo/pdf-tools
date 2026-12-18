import { readFileSync, readdirSync } from "node:fs";
import { PDFDocument, PDFRawStream, decodePDFRawStream, degrees } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { fontFileKey } from "../src/lib/annotations";
import type { FontFiles, TextAnnotation, TextEditAnnotation } from "../src/lib/annotations";
import { applyAnnotations } from "../src/lib/pdf/pdfAnnotations";
import { DEFAULT_STAMP, stampPages } from "../src/lib/pdf/pdfCreate";

const FONTS = new URL("../src-tauri/fonts/", import.meta.url);
const font = (file: string) => ({
  bytes: new Uint8Array(readFileSync(new URL(file, FONTS))),
  subset: true,
});

/** The bundled fonts, as loadAnnotationFonts gives them in the app. */
const FILES: FontFiles = {
  [fontFileKey("Noto Sans Bengali", false, false)]: font(
    "NotoSansBengali/NotoSansBengali-Regular.ttf",
  ),
  [fontFileKey("Noto Serif Bengali", false, false)]: font(
    "NotoSerifBengali/NotoSerifBengali-Regular.ttf",
  ),
  [fontFileKey("Hind Siliguri", true, false)]: font("HindSiliguri/HindSiliguri-Bold.ttf"),
};

const BANGLA = "আমি বাংলায় লিখি: ক্ষেত্র, কৌশল, প্রত্যেক";

async function streams(bytes: Uint8Array): Promise<string> {
  const document = await PDFDocument.load(bytes);
  const parts: string[] = [];
  document.context.enumerateIndirectObjects().forEach(([, object]) => {
    if (object instanceof PDFRawStream) {
      try {
        parts.push(new TextDecoder("latin1").decode(decodePDFRawStream(object).decode()));
      } catch {
        // Not a text stream.
      }
    }
  });
  return parts.join("\n");
}

async function page(): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  document.addPage([500, 300]);
  return document.save();
}

/** A PDF text string in hex (UTF-16 with its byte-order mark), as pdf-lib writes it. */
const hex = (text: string) =>
  "FEFF" +
  Array.from({ length: text.length }, (_, index) =>
    text.charCodeAt(index).toString(16).toUpperCase().padStart(4, "0"),
  ).join("");

describe("Bangla text in saved PDFs", () => {
  it("writes added Bangla text in the Bangla font, with its real text for copying", async () => {
    const annotation: TextAnnotation = {
      id: "t1",
      kind: "text",
      page: 1,
      x: 20,
      y: 250,
      width: 300,
      fontSize: 16,
      color: "#000000",
      font: "sans",
      text: `Hello ${BANGLA} 2026`,
    };
    const output = await applyAnnotations(await page(), [annotation], FILES);
    const content = await streams(output);
    // English in Helvetica, Bangla in Noto Sans Bengali.
    expect(content).toMatch(/\/F1 16 Tf <[0-9A-F]+> Tj/);
    expect(content).toMatch(/\/F2 16 Tf (-?\d+(\.\d+)? Ts )?\[[^\]]*<[0-9A-F]{4}>[^\]]*\] TJ/);
    // Punctuation the Latin font has stays in it; each Bangla piece carries its real text.
    expect(content).toContain(`/Span <</ActualText <${hex("আমি বাংলায় লিখি")}>>> BDC /F2 16 Tf`);
    expect(content).toContain(`/Span <</ActualText <${hex("প্রত্যেক ")}>>> BDC`);
  });

  it("replaces text with Bangla in the chosen Bangla font", async () => {
    const annotation: TextEditAnnotation = {
      id: "e1",
      kind: "textEdit",
      page: 1,
      cover: [20, 140, 300, 165],
      x: 22,
      baseline: 145,
      fontSize: 14,
      font: "sans",
      fontFace: "Hind Siliguri",
      bold: true,
      color: "#123456",
      text: BANGLA,
      originalText: "Old text",
      fitWidth: 200,
    };
    const output = await applyAnnotations(await page(), [annotation], FILES);
    const content = await streams(output);
    expect(content).toContain(`/Span <</ActualText <${hex(BANGLA)}>>> BDC`);
    expect(content).toContain("EMC");
    const document = await PDFDocument.load(output);
    const fonts = document.context
      .enumerateIndirectObjects()
      .map(([, object]) => String(object))
      .filter((text) => text.includes("/FontName"));
    expect(fonts.some((text) => text.includes("HindSiliguri-Bold"))).toBe(true);
  });

  // A word list with the joined letters that trip up font engines: শ্র made fontkit loop
  // forever with Tiro Bangla before the fix in fontkitFix.ts.
  const WORDS =
    "শ্রী শ্রাবণ কৌশল প্রত্যেক কর্ম ক্ষমা জ্ঞান স্বাধীনতা রাষ্ট্র উজ্জ্বল সন্ধ্যা র‍্যাব ১২৩";
  const banglaFiles = ["Bengali", "Bangla", "Siliguri", "BalooDa", "Galada", "Atma", "Mina"]
    .flatMap((part) => readdirSync(FONTS).filter((family) => family.includes(part)))
    .flatMap((family) =>
      readdirSync(new URL(`${family}/`, FONTS))
        .filter((file) => file.endsWith(".ttf"))
        .map((file) => `${family}/${file}`),
    );

  it.each(banglaFiles)("writes Bangla words in %s", async (file) => {
    const annotation: TextAnnotation = {
      id: "w1",
      kind: "text",
      page: 1,
      x: 20,
      y: 250,
      width: 460,
      fontSize: 12,
      color: "#000000",
      font: "sans",
      fontFace: "Test Bangla",
      text: WORDS,
    };
    const files: FontFiles = { [fontFileKey("Test Bangla", false, false)]: font(file) };
    const output = await applyAnnotations(await page(), [annotation], files);
    expect(await streams(output)).toContain(`/Span <</ActualText <${hex(WORDS)}>>> BDC`);
  });

  it("writes Bangla page numbers, headers, footers and watermarks", async () => {
    const document = await PDFDocument.create();
    document.addPage([500, 700]);
    document.addPage([500, 700]).setRotation(degrees(90));
    const files: FontFiles = {
      [fontFileKey("Noto Sans Bengali", false, false)]: font(
        "NotoSansBengali/NotoSansBengali-Regular.ttf",
      ),
      [fontFileKey("Noto Sans Bengali", true, false)]: font(
        "NotoSansBengali/NotoSansBengali-Bold.ttf",
      ),
    };
    const output = await stampPages(
      await document.save(),
      {
        ...DEFAULT_STAMP,
        pageNumbers: { position: "bottom-center", format: "পৃষ্ঠা {n} / {total}", start: 1 },
        header: { text: "Report: বার্ষিক প্রতিবেদন", align: "center" },
        watermark: { text: "খসড়া", opacity: 0.3, color: "#cc0000", size: 72, angle: 45 },
      },
      files,
    );
    const content = await streams(output);
    expect(content).toContain(`/Span <</ActualText <${hex("পৃষ্ঠা ")}>>> BDC`);
    expect(content).toContain(`/Span <</ActualText <${hex("বার্ষিক প্রতিবেদন")}>>> BDC`);
    expect(content).toContain(`/Span <</ActualText <${hex("খসড়া")}>>> BDC`);
    // English stays in Helvetica, and no letter is lost as "?".
    expect(content).toMatch(/<5265706F72743A20> Tj/);
    expect(content).not.toContain("<3F>");
    expect(content).toMatch(/\/GS-\d+ gs/);
  });
});
