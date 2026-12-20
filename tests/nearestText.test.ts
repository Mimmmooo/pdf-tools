import { describe, expect, it } from "vitest";
import { alongLines, isApart, isTowards, nearestText, placeOf } from "../src/lib/nearestText";

const place = (left: number, right: number, top: number, bottom: number) => ({
  left,
  right,
  top,
  bottom,
});
/** Two words on a line, the line below it, and a line beside them in another column. */
const places = [
  place(50, 90, 100, 110),
  place(95, 140, 100, 110),
  place(50, 120, 116, 126),
  place(300, 400, 100, 110),
];

describe("the text a point belongs to", () => {
  it("is the one under the point, or the nearest on the same line", () => {
    expect(nearestText(places, 60, 105)).toBe(0);
    expect(nearestText(places, 92, 105)).toBe(0);
    expect(nearestText(places, 180, 105)).toBe(1);
    expect(nearestText(places, 10, 105)).toBe(0);
    expect(nearestText(places, 280, 105)).toBe(3);
  });

  it("is the closer line in the gap between two lines", () => {
    expect(nearestText(places, 60, 112)).toBe(0);
    expect(nearestText(places, 60, 115)).toBe(2);
  });

  it("is the last line below all text, and nothing without text", () => {
    expect(nearestText(places, 70, 400)).toBe(2);
    expect(nearestText([], 70, 400)).toBe(-1);
  });

  it("tells empty space from a line, and which lines lie ahead", () => {
    expect(isApart(places[0], 112)).toBe(false);
    expect(isApart(places[0], 130)).toBe(true);
    expect(isTowards(places[2], 113, 200)).toBe(true);
    expect(isTowards(places[0], 113, 200)).toBe(false);
    expect(isTowards(places[0], 113, 20)).toBe(true);
  });

  it("follows lines that run down or up the page", () => {
    const box = { left: 10, right: 20, top: 100, bottom: 300 };
    expect(placeOf(box, 0)).toEqual(place(10, 20, 100, 300));
    expect(placeOf(box, 90)).toEqual(place(100, 300, -20, -10));
    expect(placeOf(box, 270)).toEqual(place(-300, -100, 10, 20));
    expect(alongLines(180, 5, 7)).toEqual([-5, -7]);
  });
});
