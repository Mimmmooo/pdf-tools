import { describe, expect, it } from "vitest";
import type { OcrLine } from "../src/lib/ocr/ocrLines";
import { correctSpelling } from "../src/lib/ocr/spelling";

const line = (text: string): OcrLine => ({
  text,
  confidence: 90,
  x: 0,
  baseline: 3,
  width: 100,
  size: 12,
  box: [0, 0, 100, 12],
  words: text.split(" ").map((word) => ({ text: word, confidence: 90, box: [0, 0, 10, 12] })),
});

const words = new Set(["অন্তত", "সীমান্ত", "তাঁহাদের", "ভাত"].map((word) => word.normalize("NFC")));
const known = async (word: string) => words.has(word);
const read = async (text: string, isKnown = known) =>
  (await correctSpelling([line(text)], isKnown))[0].text;

describe("correctSpelling", () => {
  it("puts right one lookalike letter when that gives a word of the dictionary", async () => {
    expect(await read("অস্তত তীহাদের সীমাম্ত।")).toBe("অন্তত তাঁহাদের সীমান্ত।");
  });

  it("leaves known words, names, Latin words and numbers alone", async () => {
    expect(await read("ভাত মস্তাজ Hard ২০২৩")).toBe("ভাত মস্তাজ Hard ২০২৩");
  });

  it("knows everyday words that are always misread", async () => {
    expect(await read("কিন্ত (কিন্ত)")).toBe("কিন্তু (কিন্তু)");
  });

  it("changes nothing when the dictionary cannot be read", async () => {
    const broken = () => Promise.reject(new Error("missing"));
    expect(await read("অস্তত", broken)).toBe("অস্তত");
  });
});
