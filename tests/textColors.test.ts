import { describe, expect, it } from "vitest";
import { TextColors } from "../src/lib/textColors";

const OPS = {
  save: 10,
  restore: 11,
  setFillRGBColor: 59,
  setFillColorN: 57,
  setFillTransparent: 92,
  showText: 44,
  showSpacedText: 45,
  nextLineShowText: 46,
  nextLineSetSpacingShowText: 47,
};

const glyphs = (text: string) => [...text].map((unicode) => ({ unicode }));

describe("text colours from drawing operations", () => {
  it("finds each item's fill colour in order, following save and restore", () => {
    const fn = [
      OPS.showText,
      OPS.save,
      OPS.setFillRGBColor,
      OPS.showText,
      OPS.restore,
      OPS.nextLineSetSpacingShowText,
      OPS.setFillRGBColor,
      OPS.showSpacedText,
    ];
    const args = [
      [glyphs("Black words")],
      null,
      [26, 77, 204],
      [glyphs("Blue")],
      null,
      [0, 0, glyphs("Black again")],
      [255, 255, 255],
      [[...glyphs("Black"), -250, ...glyphs("words")]],
    ];
    const colors = TextColors.fromOperators(fn, args, OPS);
    expect(colors.colorOf("Black words")).toBe("#000000");
    expect(colors.colorOf("Blue")).toBe("#1a4dcc");
    expect(colors.colorOf("Black again")).toBe("#000000");
    // The second "Black words" is the white one.
    expect(colors.colorOf("Black words")).toBe("#ffffff");
  });

  it("knows no colour for text drawn with a pattern or not found", () => {
    const colors = TextColors.fromOperators(
      [OPS.setFillColorN, OPS.showText],
      [[], [glyphs("Gradient")]],
      OPS,
    );
    expect(colors.colorOf("Gradient")).toBeUndefined();
    expect(colors.colorOf("Missing")).toBeUndefined();
  });

  it("knows ligatures that the font names as one letter", () => {
    const colors = TextColors.fromOperators(
      [OPS.showText, OPS.setFillRGBColor, OPS.showText],
      [[glyphs("sta\ufb00 o\ufb03ce")], [255, 0, 0], [glyphs("o\ufb00er")]],
      OPS,
    );
    expect(["sta", "ff", "o", "ffi", "ce"].map((text) => colors.colorOf(text))).toEqual(
      Array(5).fill("#000000"),
    );
    expect(["o", "ff", "er"].map((text) => colors.colorOf(text))).toEqual(Array(3).fill("#ff0000"));
  });
});
