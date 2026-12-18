import { describe, expect, it } from "vitest";
import {
  applyActualTexts,
  decodePdfText,
  needsActualText,
  spanActualTexts,
} from "../src/lib/convert/actualText";

const bytes = (text: string) => new TextEncoder().encode(text);

describe("actual text of complex scripts", () => {
  it("reads the actual text of each marked span in order", () => {
    const content = bytes(
      [
        "% a comment with BDC in it",
        "/Span<</ActualText<feff09b209c7>>> BDC (glyphs) Tj EMC",
        "/P <</MCID 3>> BDC [(a) 120 (b)] TJ EMC",
        "/Span <</ActualText (plain \\(text\\))>> BDC EMC",
        "BI /W 1 /H 1 ID \x00\xff BDC EI",
        "/OC /MC0 BDC EMC",
      ].join("\n"),
    );
    expect(spanActualTexts(content, (name) => (name === "MC0" ? "named" : null))).toEqual([
      "লে",
      null,
      "plain (text)",
      "named",
    ]);
  });

  it("decodes PDF strings", () => {
    expect(decodePdfText(Uint8Array.from([0xfe, 0xff, 0x09, 0xac]))).toBe("ব");
    expect(decodePdfText(bytes("abc"))).toBe("abc");
  });

  it("puts the letters in place of the glyphs, keeping spaces", () => {
    const glyph = (str: string, x: number, width = 10) => ({
      str,
      transform: [11, 0, 0, 11, x, 700],
      width,
    });
    const begin = { type: "beginMarkedContentProps" };
    const end = { type: "endMarkedContent" };
    const items = [
      begin,
      glyph("লা\u0002", 100),
      end,
      begin,
      glyph(" ", 110, 3),
      glyph("লেলা", 113),
      glyph("x", 123),
      end,
    ];
    const result = applyActualTexts(items, ["লা", "লেখা"]);
    expect(result.map((item) => item.str)).toEqual(["লা", " ", "লেখা"]);
    expect(result[2].width).toBe(20);
    // When the spans do not match, nothing is replaced but stray controls go.
    expect(applyActualTexts(items, ["one"]).map((item) => item.str)).toEqual([
      "লা",
      " ",
      "লেলা",
      "x",
    ]);
    expect(needsActualText("লেখা")).toBe(true);
    expect(needsActualText("Hello")).toBe(false);
  });
});
