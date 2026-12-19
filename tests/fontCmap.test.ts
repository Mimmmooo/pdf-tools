import { readFileSync } from "node:fs";
import fontkit from "@pdf-lib/fontkit";
import { describe, expect, it } from "vitest";
import { readCmap, withUnicodeMap, writeCmap } from "../src/lib/pdf/fontCmap";

const FONT = new Uint8Array(
  readFileSync(
    new URL("../src-tauri/fonts/NotoSansMath/NotoSansMath-Regular.ttf", import.meta.url),
  ),
);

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
