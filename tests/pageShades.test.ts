import { describe, expect, it } from "vitest";
import { isDarkArea } from "../src/lib/pdf/pageShades";

const pixels = (rgba: number[], count: number) => Array.from({ length: count }, () => rgba).flat();

describe("dark page edges", () => {
  it("tells dark areas from light ones", () => {
    expect(isDarkArea(pixels([15, 30, 64, 255], 50))).toBe(true);
    expect(isDarkArea(pixels([255, 255, 255, 255], 50))).toBe(false);
    expect(isDarkArea(pixels([255, 229, 153, 255], 50))).toBe(false);
  });

  it("counts transparent pixels as paper and a little dark text as light", () => {
    expect(isDarkArea(pixels([0, 0, 0, 0], 50))).toBe(false);
    expect(isDarkArea([...pixels([0, 0, 0, 255], 5), ...pixels([255, 255, 255, 255], 45)])).toBe(
      false,
    );
  });
});
