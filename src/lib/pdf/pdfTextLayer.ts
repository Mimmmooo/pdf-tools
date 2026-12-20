import {
  beginText,
  endText,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  popGraphicsState,
  pushGraphicsState,
  setCharacterSqueeze,
  setFontAndSize,
  setTextMatrix,
  setTextRenderingMode,
  showText,
  TextRenderingMode,
} from "pdf-lib";
import type { PDFOperator, PDFPage, PDFRef } from "pdf-lib";
import { BLANK_FONT, BLANK_FONT_NAME, BLANK_FONT_WIDTH } from "./blankFont";
import { isolateContent } from "./pdfAnnotations";

/** A word read from a picture, where it is on the page, in the page's own units. */
export interface PlacedWord {
  text: string;
  /** Where the word starts, at the foot of its letters. */
  x: number;
  y: number;
  width: number;
  /** Height of its line. */
  size: number;
  /** Direction it is written in, in degrees, counterclockwise. */
  angle: number;
  /** Room up to the next word of the line; none after the last one. */
  gap?: number;
}

/** Letters of the text as the two-byte codes the blank font uses. */
const codes = (text: string) =>
  Array.from({ length: text.length }, (_, index) =>
    text.charCodeAt(index).toString(16).padStart(4, "0"),
  ).join("");

const hex = (value: number, digits: number) => value.toString(16).padStart(digits, "0");

/** Tells other programs that every code is the Unicode number of its letter. */
function unicodeMap(): string {
  const rows = Array.from({ length: 256 }, (_, high) => {
    const first = hex(high, 2);
    return `<${first}00> <${first}ff> <${first}00>`;
  });
  const blocks: string[] = [];
  for (let at = 0; at < rows.length; at += 100) {
    const part = rows.slice(at, at + 100);
    blocks.push(`${part.length} beginbfrange\n${part.join("\n")}\nendbfrange`);
  }
  return [
    "/CIDInit /ProcSet findresource begin",
    "12 dict begin",
    "begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
    "/CMapName /Adobe-Identity-UCS def",
    "/CMapType 2 def",
    "1 begincodespacerange\n<0000> <ffff>\nendcodespacerange",
    ...blocks,
    "endcmap",
    "CMapName currentdict /CMap defineresource pop",
    "end",
    "end",
  ].join("\n");
}

function embedBlankFont(pdf: PDFDocument): PDFRef {
  const { context } = pdf;
  const bytes = Uint8Array.from(atob(BLANK_FONT), (letter) => letter.charCodeAt(0));
  const file = context.register(context.flateStream(bytes, { Length1: bytes.length }));
  const descriptor = context.register(
    context.obj({
      Type: "FontDescriptor",
      FontName: BLANK_FONT_NAME,
      Flags: 5,
      FontBBox: [0, -200, BLANK_FONT_WIDTH, 800],
      ItalicAngle: 0,
      Ascent: 800,
      Descent: -200,
      CapHeight: 800,
      StemV: 80,
      FontFile2: file,
    }),
  );
  // Every code is drawn with the one empty letter.
  const glyphs = new Uint8Array(65536 * 2);
  for (let at = 1; at < glyphs.length; at += 2) glyphs[at] = 1;
  const letters = context.register(
    context.obj({
      Type: "Font",
      Subtype: "CIDFontType2",
      BaseFont: BLANK_FONT_NAME,
      CIDSystemInfo: {
        Registry: PDFHexString.fromText("Adobe"),
        Ordering: PDFHexString.fromText("Identity"),
        Supplement: 0,
      },
      FontDescriptor: descriptor,
      DW: BLANK_FONT_WIDTH,
      CIDToGIDMap: context.register(context.flateStream(glyphs)),
    }),
  );
  return context.register(
    context.obj({
      Type: "Font",
      Subtype: "Type0",
      BaseFont: BLANK_FONT_NAME,
      Encoding: "Identity-H",
      DescendantFonts: [letters],
      ToUnicode: context.register(context.flateStream(unicodeMap())),
    }),
  );
}

function writeWords(page: PDFPage, font: PDFRef, words: PlacedWord[]) {
  const name = page.node.newFontDictionary("PictureText", font);
  const operators: PDFOperator[] = [
    pushGraphicsState(),
    beginText(),
    setTextRenderingMode(TextRenderingMode.Invisible),
  ];
  for (const word of words) {
    const natural = (word.text.length * BLANK_FONT_WIDTH * word.size) / 1000;
    if (natural <= 0 || word.width <= 0) continue;
    const turn = (word.angle * Math.PI) / 180;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    operators.push(
      setFontAndSize(name, word.size),
      setCharacterSqueeze((word.width / natural) * 100),
      setTextMatrix(cos, sin, -sin, cos, word.x, word.y),
      showText(PDFHexString.of(codes(word.text))),
    );
    if (word.gap) {
      const space = (BLANK_FONT_WIDTH * word.size) / 1000;
      operators.push(
        setCharacterSqueeze((word.gap / space) * 100),
        showText(PDFHexString.of(codes(" "))),
      );
    }
  }
  page.pushOperators(...operators, endText(), popGraphicsState());
}

/** Whether a page already has invisible text of this kind, so it is not written twice. */
function hasBlankFont(page: PDFPage): boolean {
  const fonts = page.node.Resources()?.lookupMaybe(PDFName.of("Font"), PDFDict);
  return (fonts?.values() ?? []).some((value) => {
    const font = page.doc.context.lookup(value);
    return (
      font instanceof PDFDict && font.get(PDFName.of("BaseFont"))?.toString().includes("GlyphLess")
    );
  });
}

/**
 * Put the words read from pictures over them as invisible text, so any PDF program can select,
 * search and copy them. `pages` holds the words of each page, in order.
 */
export async function writePictureText(
  bytes: Uint8Array,
  pages: PlacedWord[][],
): Promise<Uint8Array> {
  if (pages.every((words) => words.length === 0)) return bytes;
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  let font: PDFRef | undefined;
  pdf.getPages().forEach((page, index) => {
    const words = pages[index] ?? [];
    if (words.length === 0 || hasBlankFont(page)) return;
    font ??= embedBlankFont(pdf);
    isolateContent(pdf, page);
    writeWords(page, font, words);
  });
  return font ? pdf.save() : bytes;
}
