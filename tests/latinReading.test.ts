import { describe, expect, it } from "vitest";
import { HEIGHT, blockOf, cropOf, decode } from "../src/lib/ocr/latinReading";

const ALPHABET = ["", "a", "b", "l", "1", " "];

/** Scores that make `classes[step]` the likeliest at every step, as sure as `sure`. */
function scoresOf(classes: number[], sure = 0.9) {
  const scores = new Float32Array(classes.length * ALPHABET.length).fill(
    (1 - sure) / (ALPHABET.length - 1),
  );
  classes.forEach((best, step) => (scores[step * ALPHABET.length + best] = sure));
  return scores;
}

describe("decode", () => {
  it("counts a letter that goes on over several steps once, and a doubled one twice", () => {
    const letters = decode(scoresOf([0, 2, 2, 1, 3, 3, 0, 3, 0]), 9, ALPHABET.length, ALPHABET);
    expect(letters.map(({ text }) => text).join("")).toBe("ball");
    expect(letters.map(({ step }) => step)).toEqual([1, 3, 4, 7]);
    expect(letters[0].confidence).toBeCloseTo(0.9);
  });
});

describe("blockOf", () => {
  const crop = { data: new Float32Array(0), width: 80, left: 100, top: 50, scale: 1 };
  const piece = { x0: 100, y0: 50, x1: 180, y1: 70 };
  const letter = (text: string, step: number, confidence = 0.99) => ({ text, step, confidence });

  it("makes words at spaces, in the places of their letters", () => {
    const block = blockOf(
      [letter("a", 1), letter("b", 2, 0.7), letter(" ", 3), letter("1", 4)],
      10,
      crop,
      piece,
    );
    const words = block!.paragraphs[0].lines[0].words;
    expect(words.map(({ text }) => text)).toEqual(["ab", "1"]);
    expect(words[0].bbox).toEqual({ x0: 108, y0: 50, x1: 124, y1: 70 });
    expect(words[0].confidence).toBeCloseTo(70);
  });

  it("puts a space where the letters stand far apart", () => {
    const letters = [0, 1, 2, 3, 12, 13].map((step) => letter("a", step));
    const words = blockOf(letters, 20, crop, piece)!.paragraphs[0].lines[0].words;
    expect(words.map(({ text }) => text)).toEqual(["aaaa", "aa"]);
  });

  it("gives nothing for a piece without letters", () => {
    expect(blockOf([], 10, crop, piece)).toBeUndefined();
  });
});

describe("cropOf", () => {
  it("scales a piece with some room around it to the model's height, dark as -1", () => {
    const [width, height] = [200, 60];
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    for (let y = 20; y < 40; y += 1) {
      for (let x = 20; x < 100; x += 1) data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
    }
    const crop = cropOf({ data, width, height }, { x0: 20, y0: 20, x1: 100, y1: 40 });
    expect(crop.data).toHaveLength(3 * HEIGHT * crop.width);
    expect([crop.left, crop.top, crop.scale]).toEqual([15, 15, 30 / HEIGHT]);
    expect(crop.width).toBe(144);
    const at = (x: number, y: number, plane = 0) =>
      crop.data[plane * HEIGHT * crop.width + y * crop.width + x];
    expect(at(72, 24)).toBeCloseTo(-1);
    expect(at(72, 24, 2)).toBeCloseTo(-1);
    expect(at(2, 2)).toBeCloseTo(1);
  });

  it("takes what lies outside the picture for white paper", () => {
    const data = new Uint8ClampedArray(40 * 20 * 4);
    const crop = cropOf({ data, width: 40, height: 20 }, { x0: 0, y0: 0, x1: 40, y1: 20 });
    expect(crop.data[0]).toBeCloseTo(1);
    expect(crop.data[HEIGHT * crop.width - 1]).toBeCloseTo(1);
    expect(crop.data[(HEIGHT / 2) * crop.width + crop.width / 2]).toBeCloseTo(-1);
  });
});
