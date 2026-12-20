import { describe, expect, it } from "vitest";
import {
  banglaShare,
  isSure,
  linesFromBlocks,
  mergeReadings,
  mostlyDrawnText,
  tidyLines,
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
    expect(mergeReadings(first, second).map(({ text }) => text)).toEqual([
      "আমার সোনার বাংলা",
      "Word document",
    ]);
  });

  it("tells Bangla pages from others", () => {
    expect(banglaShare([line("আমার সোনার বাংলা", 90)])).toBeGreaterThan(0.6);
    expect(banglaShare([line("Only English here", 90)])).toBe(0);
  });

  const at = (text: string, x1: number, x2: number, confidence = 90, y = 100, high = 12) => ({
    text,
    confidence,
    box: [x1, y, x2, y + high] as [number, number, number, number],
  });
  const row = (words: ReturnType<typeof at>[], y = 100): OcrLine => ({
    ...line(words.map((word) => word.text).join(" "), 90, y + 3),
    words,
    box: [words[0].box[0], y, words.at(-1)!.box[2], y + 12],
  });

  it("takes an amount from a reader of digits over the two words of the first", () => {
    const first = [row([at("Total", 10, 40), at("165.", 60, 80, 92), at("68", 84, 96)])];
    const second = [row([at("Total", 10, 40, 99), at("165.00", 60, 97, 99)])];
    expect(mergeReadings(first, second, new Set(), true)[0].text).toBe("Total 165.00");
    expect(mergeReadings(first, second)[0].text).toBe("Total 165.68");
  });

  it("keeps the spaces that the first reading saw", () => {
    const merged = mergeReadings(
      [row([at("EEE", 10, 40, 60), at("2113", 45, 80, 60)])],
      [row([at("EEE2113", 10, 80, 99)])],
      new Set(),
      true,
    );
    expect(merged[0].text).toBe("EEE 2113");
  });

  it("makes a word read alike twice as sure as the surer reading", () => {
    const merged = mergeReadings(
      [row([at("Lab", 10, 30, 41), at("5", 34, 40, 41)])],
      [row([at("Lab", 10, 30, 99), at("5", 34, 40, 99)])],
    );
    expect(merged[0].confidence).toBeGreaterThan(90);
  });

  it("keeps a whole word over a sure part of it", () => {
    const merged = mergeReadings(
      [row([at("Mail", 5, 8), at("team@northwind.org", 10, 100, 48)])],
      [row([at("team@nor", 10, 50, 99)])],
    );
    expect(merged[0].text).toBe("Mail team@northwind.org");
  });

  it("leaves out a guess that stands over two rows of sure words", () => {
    const merged = mergeReadings(
      [row([at("anh", 10, 40, 36, 100, 40)])],
      [row([at("North", 10, 40, 99, 105)], 105), row([at("South", 10, 40, 99, 125)], 125)],
    );
    expect(merged.map(({ text }) => text).sort()).toEqual(["North", "South"]);
  });

  it("keeps the mark at the end of a sentence that one reading missed, once", () => {
    const merged = mergeReadings(
      [row([at("সে", 10, 20), at("গেল", 25, 45, 95)])],
      [row([at("সে", 10, 20), at("গেল।", 25, 48, 80)])],
    );
    expect(merged[0].text).toBe("সে গেল।");
  });

  it("prefers a known Bangla word to a short Latin one between Bangla words", () => {
    const merged = mergeReadings(
      [row([at("লোকজ", 10, 30), at("AT", 35, 50, 70), at("আছে", 55, 70)])],
      [row([at("লোকজ", 10, 30), at("যন্ত্র", 35, 50, 60), at("আছে", 55, 70)])],
      new Set(["AT", "যন্ত্র"]),
    );
    expect(merged[0].text).toBe("লোকজ যন্ত্র আছে");
  });

  it("takes apart one tall guess that stands for the starts of two rows", () => {
    const first = [
      row([at("আও", 10, 40, 24, 80, 32), at("পেয়েছি", 45, 80), at("আমি", 85, 99)]),
      row([at("ওঠে", 42, 60, 90, 80)], 80),
    ];
    const second = [
      row([at("এই", 10, 20), at("যে", 25, 38), at("পেয়েছি", 45, 80), at("আমি", 85, 99)]),
      row([at("করে", 10, 38, 90, 80), at("ওঠে", 42, 60, 90, 80)], 80),
    ];
    expect(mergeReadings(first, second).map(({ text }) => text)).toEqual([
      "এই যে পেয়েছি আমি",
      "করে ওঠে",
    ]);
  });

  it("keeps the decimal point that one reading missed", () => {
    const merged = mergeReadings([row([at("85", 10, 30, 96)])], [row([at("8.5", 10, 30, 80)])]);
    expect(merged[0].text).toBe("8.5");
    const kept = mergeReadings([row([at("8.5", 10, 30, 80)])], [row([at("85", 10, 30, 96)])]);
    expect(kept[0].text).toBe("8.5");
  });

  it("tells a reading that makes sense from a guess", () => {
    expect(isSure([row([at("Region", 10, 40, 96), at("C", 60, 66, 40)])])).toBe(true);
    expect(isSure([row([at("WN", 10, 40, 50), at("2022", 60, 80, 90)])])).toBe(false);
    expect(isSure([])).toBe(false);
  });

  it("joins an amount that came in two parts, but not the number of an item", () => {
    const text = (words: ReturnType<typeof at>[]) => tidyLines([row(words)])[0].text;
    expect(text([at("Total", 10, 40), at("1,250.", 60, 90), at("00", 95, 105)])).toBe(
      "Total 1,250.00",
    );
    expect(text([at("Day", 10, 40), at("08:", 60, 78), at("30", 82, 94)])).toBe("Day 08:30");
    expect(text([at("Room", 10, 40), at("2:", 60, 70), at("75", 74, 86)])).toBe("Room 2: 75");
    expect(text([at("1.", 10, 16), at("25", 20, 30), at("eggs", 34, 60)])).toBe("1. 25 eggs");
  });
});
