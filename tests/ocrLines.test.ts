import { describe, expect, it } from "vitest";
import {
  banglaShare,
  linesFromBlocks,
  mergeReadings,
  mostlyDrawnText,
  worthSecondReading,
} from "../src/lib/ocr/ocrLines";
import type { OcrLine, RecognizedBlock } from "../src/lib/ocr/ocrLines";

const line = (text: string, confidence: number, baseline = 100): OcrLine => ({
  text,
  confidence,
  x: 10,
  baseline,
  width: 100,
  size: 12,
  box: [10, baseline - 3, 110, baseline + 10],
  words: text.split(" ").map((word, index, all) => ({
    text: word,
    confidence,
    box: [
      10 + (index * 100) / all.length,
      baseline - 3,
      8 + ((index + 1) * 100) / all.length,
      baseline + 10,
    ],
  })),
});

describe("recognised text", () => {
  it("places lines in points from the bottom of the page", () => {
    const bbox = { x0: 100, y0: 100, x1: 300, y1: 140 };
    const blocks = [
      {
        blocktype: "FLOWING_TEXT",
        bbox,
        paragraphs: [
          {
            lines: [
              {
                bbox,
                baseline: { x0: 100, y0: 130, x1: 300, y1: 130 },
                confidence: 90,
                words: [{ text: "আমার", confidence: 90, bbox }],
              },
            ],
          },
        ],
      },
    ] as unknown as RecognizedBlock[];
    const { lines } = linesFromBlocks(blocks, 2, 400);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ text: "আমার", x: 50, baseline: 335, width: 100 });
  });

  it("finds pages whose letters are only drawn", () => {
    expect(mostlyDrawnText("", [], { curves: 5000, picture: 0 })).toBe(true);
    expect(mostlyDrawnText("", [], { curves: 0, picture: 0.95 })).toBe(true);
    expect(mostlyDrawnText("", [], { curves: 0, picture: 0 })).toBe(false);
    expect(
      mostlyDrawnText("A page full of ordinary text. ".repeat(20), [], { curves: 10, picture: 0 }),
    ).toBe(false);
  });

  it("takes doubtful lines from a second reading that is surer", () => {
    const first = [line("আমার সোনার বাংলা", 90, 100), line("হুয়াড ডোকু", 30, 60)];
    const second = [line("ABS VT", 40, 100), line("Word document", 95, 60)];
    expect(worthSecondReading(first)).toBe(true);
    expect(worthSecondReading(first.slice(0, 1))).toBe(false);
    expect(mergeReadings(first, second).map(({ text }) => text)).toEqual([
      "আমার সোনার বাংলা",
      "Word document",
    ]);
  });

  it("tells Bangla pages from others", () => {
    expect(banglaShare([line("আমার সোনার বাংলা", 90)])).toBeGreaterThan(0.6);
    expect(banglaShare([line("Only English here", 90)])).toBe(0);
  });
});
