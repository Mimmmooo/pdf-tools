import { readFileSync } from "node:fs";
import fontkit from "@pdf-lib/fontkit";
import { describe, expect, it } from "vitest";
import { readCmap, withUnicodeMap, writeCmap } from "../src/lib/pdf/fontCmap";

const FONT = new Uint8Array(
  readFileSync(
    new URL("../src-tauri/fonts/NotoSansMath/NotoSansMath-Regular.ttf", import.meta.url),
  ),
);

/** The font with a copy of glyph 0 at its end, at the private code E000, as pdf.js makes it. */
function addLastGlyph(font: Uint8Array): Uint8Array {
  const data = new DataView(font.buffer, font.byteOffset, font.byteLength);
  const tables = Array.from({ length: data.getUint16(4) }, (_, index) => {
    const at = 12 + index * 16;
    const start = data.getUint32(at + 8);
    return {
      tag: String.fromCharCode(...font.subarray(at, at + 4)),
      data: font.slice(start, start + data.getUint32(at + 12)),
    };
  });
  const table = (tag: string) => tables.find((item) => item.tag === tag)!;
  const numbers = (tag: string) => new DataView(table(tag).data.buffer);
  const count = numbers("maxp").getUint16(4);
  const long = numbers("head").getUint16(50) !== 0;
  const places = Array.from({ length: count + 1 }, (_, glyph) =>
    long ? numbers("loca").getUint32(glyph * 4) : numbers("loca").getUint16(glyph * 2) * 2,
  );
  const glyf = table("glyf").data.subarray(0, places[count]);
  table("glyf").data = new Uint8Array([...glyf, ...glyf.subarray(places[0], places[1])]);
  const loca = new DataView(new ArrayBuffer((count + 2) * 4));
  [...places, places[count] + places[1] - places[0]].forEach((place, glyph) =>
    loca.setUint32(glyph * 4, place),
  );
  table("loca").data = new Uint8Array(loca.buffer);
  numbers("head").setUint16(50, 1);
  numbers("maxp").setUint16(4, count + 1);
  table("cmap").data = writeCmap(readCmap(table("cmap").data).set(0xe000, count));
  const size = 12 + tables.length * 16 + tables.reduce((n, t) => n + ((t.data.length + 3) & ~3), 0);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  out.set(font.subarray(0, 12));
  let offset = 12 + tables.length * 16;
  tables.forEach(({ tag, data: bytes }, index) => {
    const at = 12 + index * 16;
    for (let letter = 0; letter < 4; letter += 1) out[at + letter] = tag.charCodeAt(letter);
    view.setUint32(at + 8, offset);
    view.setUint32(at + 12, bytes.length);
    out.set(bytes, offset);
    offset += (bytes.length + 3) & ~3;
  });
  return out;
}

describe("fonts taken from a PDF", () => {
  it("reads back the character map it writes", () => {
    const glyphs = new Map([
      [0x41, 5],
      [0x42, 6],
      [0x2211, 40],
    ]);
    expect([...readCmap(writeCmap(glyphs))]).toEqual([...glyphs]);
  });

  it("maps real letters to the glyphs a PDF has under private codes", () => {
    // Code 1 of the PDF means "A" but is drawn with the sum sign of the font.
    const mapped = withUnicodeMap(FONT, [undefined, "A"], [undefined, 0x2211]);
    expect(mapped).not.toBeNull();
    const [before, after] = [FONT, mapped!].map((bytes) => fontkit.create(bytes as never));
    expect(after.glyphForCodePoint(0x41).id).toBe(before.glyphForCodePoint(0x2211).id);
    expect(after.hasGlyphForCodePoint(0x42)).toBe(false);
  });

  it("does not take the empty box for a letter the font lacks", () => {
    const font = fontkit.create(FONT as never);
    // pdf.js adds a copy of the box as the last glyph and points all missing letters at it.
    const box = font.getGlyph(0);
    const tables = addLastGlyph(FONT);
    const last = fontkit.create(tables as never);
    expect(last.numGlyphs).toBe(font.numGlyphs + 1);
    expect(last.getGlyph(font.numGlyphs).path.commands).toEqual(box.path.commands);
    const mapped = fontkit.create(withUnicodeMap(tables, ["A", "z"], [0x2211, 0xe000])! as never);
    expect(mapped.hasGlyphForCodePoint(0x41)).toBe(true);
    expect(mapped.hasGlyphForCodePoint(0x7a)).toBe(false);
  });

  it("finds the space that pdf.js leaves out of the character map", () => {
    const font = fontkit.create(FONT as never);
    const width = (font.glyphForCodePoint(0x20).advanceWidth * 1000) / font.unitsPerEm;
    // Code 2 is the space, with a width but no code in the file.
    const map = [undefined, "A", " "];
    const mapped = fontkit.create(
      withUnicodeMap(FONT, map, [undefined, 0x2211], [undefined, 700, width])! as never,
    );
    expect(mapped.hasGlyphForCodePoint(0x20)).toBe(true);
    const space = mapped.glyphForCodePoint(0x20);
    expect(space.path.commands).toHaveLength(0);
    expect((space.advanceWidth * 1000) / mapped.unitsPerEm).toBeCloseTo(width, 0);
  });

  it("gives up when no letter is known", () => {
    expect(withUnicodeMap(FONT, [], [])).toBeNull();
  });
});
