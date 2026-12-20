import { describe, expect, it } from "vitest";
import { evenOut } from "../src/lib/ocr/evenOut";
import { onPage, piecesOf, sheetOf, standSideBySide } from "../src/lib/ocr/pieces";

type Color = [number, number, number];

function picture(width: number, height: number, color: Color) {
  const data = new Uint8ClampedArray(width * height * 4);
  const fill = (x0: number, y0: number, x1: number, y1: number, shade: Color) => {
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) data.set([...shade, 255], (y * width + x) * 4);
    }
  };
  fill(0, 0, width, height, color);
  const at = (x: number, y: number) => data[(y * width + x) * 4];
  return { pixels: { data, width, height }, fill, at };
}

const WHITE: Color = [255, 255, 255];
const BLACK: Color = [0, 0, 0];
const BLUE: Color = [37, 99, 235];

/** Upright strokes like a row of letters, 6 wide and 24 high. */
const letters = (
  fill: ReturnType<typeof picture>["fill"],
  x: number,
  y: number,
  count: number,
  shade: Color,
) => {
  for (let index = 0; index < count; index += 1) {
    fill(x + index * 14, y, x + index * 14 + 6, y + 24, shade);
  }
};

describe("evenOut", () => {
  it("makes light letters on a button dark on white", () => {
    const { pixels, fill, at } = picture(600, 300, WHITE);
    fill(100, 100, 300, 160, BLUE);
    letters(fill, 130, 118, 8, WHITE);
    evenOut(pixels);
    expect(at(133, 130)).toBeLessThan(80);
    expect(at(140, 130)).toBeGreaterThan(220);
    expect(at(110, 110)).toBeGreaterThan(220);
  });

  it("does not take a thick word whose letters hang together for a button", () => {
    const { pixels, fill, at } = picture(600, 300, WHITE);
    // A bar along the top with letters below it, two of them closed, as in Bangla.
    fill(100, 100, 260, 110, BLACK);
    for (const x of [100, 130, 170, 210]) fill(x, 110, x + 10, 150, BLACK);
    fill(130, 140, 180, 150, BLACK);
    evenOut(pixels);
    expect(at(150, 105)).toBeLessThan(60);
    expect(at(135, 130)).toBeLessThan(60);
    expect(at(150, 125)).toBeGreaterThan(220);
  });

  it("does not take a large letter for a button", () => {
    const { pixels, fill, at } = picture(600, 400, WHITE);
    // A thick "B": two holes and a notch at its right side.
    fill(100, 100, 220, 260, BLACK);
    fill(140, 130, 180, 165, WHITE);
    fill(140, 195, 180, 230, WHITE);
    fill(195, 165, 220, 195, WHITE);
    for (const y of [100, 235]) fill(195, y, 220, y + 25, WHITE);
    evenOut(pixels);
    expect(at(120, 180)).toBeLessThan(60);
    expect(at(160, 150)).toBeGreaterThan(220);
  });

  it("keeps a table header when a tinted cell runs over into the page", () => {
    const { pixels, fill, at } = picture(600, 400, WHITE);
    fill(100, 60, 500, 120, [255, 224, 130]);
    letters(fill, 130, 78, 8, BLACK);
    // The frame is closer to the colour of the cell than to that of the page.
    fill(100, 200, 220, 260, [206, 206, 206]);
    fill(104, 204, 216, 256, [236, 236, 236]);
    letters(fill, 130, 218, 4, BLACK);
    evenOut(pixels);
    expect(at(133, 90)).toBeLessThan(80);
    expect(at(400, 90)).toBeGreaterThan(220);
  });

  it("makes faint letters dark", () => {
    const { pixels, fill, at } = picture(600, 300, [243, 244, 246]);
    letters(fill, 100, 100, 20, [180, 184, 190]);
    evenOut(pixels);
    expect(at(103, 110)).toBeLessThan(110);
    expect(at(50, 50)).toBeGreaterThan(240);
  });
});

describe("pieces of text", () => {
  it("keeps the cells of a table apart and leaves out its lines", () => {
    const { pixels, fill } = picture(600, 200, WHITE);
    letters(fill, 30, 50, 5, BLACK);
    fill(106, 20, 108, 120, BLACK);
    letters(fill, 116, 50, 3, BLACK);
    fill(10, 20, 400, 22, BLACK);
    const pieces = piecesOf(pixels);
    expect(pieces.map(({ x0, x1 }) => [x0, x1])).toEqual([
      [30, 92],
      [116, 150],
    ]);
    expect(standSideBySide(pieces)).toBe(true);
  });

  it("keeps a decimal point with its number", () => {
    const { pixels, fill } = picture(400, 200, WHITE);
    letters(fill, 50, 50, 2, BLACK);
    fill(76, 70, 80, 74, BLACK);
    letters(fill, 90, 50, 2, BLACK);
    expect(piecesOf(pixels)).toHaveLength(1);
  });

  it("puts what was read from the list back in its place", () => {
    const { pixels, fill } = picture(600, 200, WHITE);
    letters(fill, 40, 60, 3, BLACK);
    letters(fill, 300, 60, 3, BLACK);
    const { picture: sheet, rows } = sheetOf(pixels, piecesOf(pixels));
    expect(sheet.height).toBeGreaterThan(sheet.width / 2);
    const { left, top } = rows[1];
    const bbox = { x0: left + 3, y0: top + 3, x1: left + 37, y1: top + 27 };
    const line = {
      bbox,
      baseline: bbox,
      confidence: 90,
      words: [{ text: "12", bbox, confidence: 90 }],
    };
    const [block] = onPage([{ bbox, paragraphs: [{ lines: [line] }] }], rows);
    expect(block.paragraphs[0].lines[0].words[0].bbox).toEqual({
      x0: 300,
      y0: 60,
      x1: 334,
      y1: 84,
    });
  });
});
