import { describe, expect, it } from "vitest";
import { leanAgain, leanOf } from "../src/lib/ocr/deskew";
import type { OcrLine } from "../src/lib/ocr/ocrLines";
import { greyPicture } from "../src/lib/ocr/pictureFile";

/** Rows of letter-like blocks that lean by `degrees`, going down to the right. */
function rows(degrees: number, width = 800, height = 600) {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const slope = Math.tan((degrees * Math.PI) / 180);
  for (let y = 0; y < height; y += 1) {
    for (let x = 60; x < width - 60; x += 1) {
      const level = y - (x - width / 2) * slope;
      const inRow = level > 80 && level < height - 80 && level % 40 < 18;
      if (inRow && x % 14 < 9) data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
    }
  }
  return { data, width, height };
}

describe("leaning pictures", () => {
  it.each([-5, -1.5, 0, 2.5, 6])("finds how far lines lean: %s degrees", (degrees) => {
    expect(Math.abs(leanOf(rows(degrees)) - degrees)).toBeLessThan(0.25);
  });

  it("takes an empty picture as straight", () => {
    expect(
      leanOf({ data: new Uint8ClampedArray(400 * 400 * 4).fill(255), width: 400, height: 400 }),
    ).toBe(0);
  });

  it("puts words back where they are on the leaning picture", () => {
    const line: OcrLine = {
      text: "a b",
      confidence: 90,
      x: 0,
      baseline: 50,
      width: 100,
      size: 10,
      box: [0, 45, 100, 55],
      words: [
        { text: "a", confidence: 90, box: [0, 45, 10, 55] },
        { text: "b", confidence: 90, box: [90, 45, 100, 55] },
      ],
    };
    const [{ words, box }] = leanAgain([line], 5, 100, 100);
    // The start of the line stands higher than its end, by the width times the slope.
    expect(words[0].box[1] - words[1].box[1]).toBeCloseTo(90 * Math.sin((5 * Math.PI) / 180), 1);
    expect(box[1]).toBe(words[1].box[1]);
    expect(leanAgain([line], 0, 100, 100)).toEqual([line]);
  });
});

it("writes a grey picture the engine can read", () => {
  const data = new Uint8ClampedArray([10, 10, 10, 255, 200, 200, 200, 255]);
  const file = greyPicture({ data, width: 2, height: 1 });
  expect(new TextDecoder().decode(file.subarray(0, 11))).toBe("P5\n2 1\n255\n");
  expect([...file.subarray(11)]).toEqual([10, 200]);
});
