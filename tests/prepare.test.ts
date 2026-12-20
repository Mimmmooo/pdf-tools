import { describe, expect, it } from "vitest";
import { keepReading, keptReading } from "../src/lib/ocr/kept";
import { emptyCorners, pictureKey, prepare, turned } from "../src/lib/ocr/prepare";

function picture(width: number, height: number) {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const ink = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
    }
  };
  return { picture: { data, width, height }, ink };
}

const shadeAt = (
  { data, width }: { data: Uint8ClampedArray; width: number },
  x: number,
  y: number,
) => data[(y * width + x) * 4];

describe("turned", () => {
  it("leaves a level picture as it is", () => {
    const { picture: level, ink } = picture(40, 30);
    ink(5, 5, 20, 10);
    expect([...turned(level, 0).data]).toEqual([...level.data]);
  });

  it("turns a picture around its middle", () => {
    const { picture: leaning, ink } = picture(101, 101);
    // Leaning a quarter turn: a mark right of the middle comes to lie above it.
    ink(80, 48, 90, 53);
    const level = turned(leaning, 90);
    expect(shadeAt(level, 50, 15)).toBeLessThan(60);
    expect(shadeAt(level, 50, 85)).toBeGreaterThan(200);
    expect(shadeAt(level, 85, 50)).toBeGreaterThan(200);
  });
});

describe("emptyCorners", () => {
  it("whitens what lies outside the turned picture, not its middle", () => {
    const { picture: dark } = picture(100, 100);
    dark.data.fill(0);
    emptyCorners(dark, 10);
    expect(shadeAt(dark, 0, 0)).toBe(255);
    expect(shadeAt(dark, 50, 50)).toBe(0);
  });
});

describe("prepare", () => {
  it("gives the pieces of text and a picture file for the engine", () => {
    const { picture: page, ink } = picture(300, 120);
    for (let letter = 0; letter < 6; letter += 1) ink(40 + letter * 14, 40, 46 + letter * 14, 64);
    const key = pictureKey(page);
    const prepared = prepare(page, key);
    expect(prepared.key).toBe(key);
    expect(prepared.lean).toBe(0);
    expect(prepared.pieces).toHaveLength(1);
    expect(new TextDecoder().decode(prepared.file.subarray(0, 2))).toBe("P5");
  });

  it("tells pictures apart by their pixels", () => {
    const one = picture(50, 50);
    const two = picture(50, 50);
    two.ink(10, 10, 11, 11);
    expect(pictureKey(one.picture)).toBe(pictureKey(picture(50, 50).picture));
    expect(pictureKey(one.picture)).not.toBe(pictureKey(two.picture));
  });
});

describe("kept readings", () => {
  it("does without a database, reading each time", async () => {
    await expect(keepReading("key", { lines: [], pictures: [] })).resolves.toBeUndefined();
    await expect(keptReading("key")).resolves.toBeUndefined();
  });
});
