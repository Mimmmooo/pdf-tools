import { clampSearchSize } from "../src/lib/searchSize";
import { describe, expect, it } from "vitest";
import { bookOffsets, visiblePageRange } from "../src/lib/pageWindow";
import {
  anchoredScroll,
  clampZoom,
  fitViewZoom,
  fitWidthZoom,
  formatZoom,
  nextRotation,
  stepZoom,
  zoomFromWheel,
} from "../src/lib/zoom";

// 100 pages, each 1000px tall with a 20px gap.
const offsets = Array.from({ length: 100 }, (_, index) => ({
  top: index * 1020,
  bottom: index * 1020 + 1000,
}));

describe("visiblePageRange", () => {
  it("starts at the first page", () => {
    expect(visiblePageRange(offsets, 0, 800, 0)).toEqual({ first: 1, last: 1, current: 1 });
  });

  it("includes neighbours within the margin", () => {
    expect(visiblePageRange(offsets, 0, 800, 1500)).toEqual({ first: 1, last: 3, current: 1 });
  });

  it("tracks the page crossing the top third of the view", () => {
    const window = visiblePageRange(offsets, 50 * 1020 + 900, 900, 0);
    expect(window.current).toBe(52);
    expect(window.first).toBe(51);
    expect(window.last).toBe(52);
  });

  it("clamps at the end of the document", () => {
    const window = visiblePageRange(offsets, 99 * 1020, 900, 3000);
    expect(window.last).toBe(100);
    expect(window.current).toBe(100);
  });

  it("handles an empty document", () => {
    expect(visiblePageRange([], 0, 800, 100)).toEqual({ first: 1, last: 0, current: 1 });
  });
});

describe("zoom helpers", () => {
  it("clamps to the supported range", () => {
    expect(clampZoom(0.01)).toBe(0.25);
    expect(clampZoom(10)).toBe(5);
    expect(clampZoom(Number.NaN)).toBe(1);
  });

  it("steps through preset zoom levels", () => {
    expect(stepZoom(1, 1)).toBe(1.1);
    expect(stepZoom(1, -1)).toBe(0.9);
    expect(stepZoom(1.3, 1)).toBe(1.5);
    expect(stepZoom(5, 1)).toBe(5);
    expect(stepZoom(0.25, -1)).toBe(0.25);
  });

  it("fits the page width to the container", () => {
    expect(fitWidthZoom(1272, 612)).toBe(2);
    expect(fitWidthZoom(0, 612)).toBe(1);
  });

  it("rotates in both directions", () => {
    expect(nextRotation(0, 90)).toBe(90);
    expect(nextRotation(0, -90)).toBe(270);
    expect(nextRotation(270, 90)).toBe(0);
  });

  it("formats zoom as a percentage", () => {
    expect(formatZoom(1.25)).toBe("125%");
  });
});

describe("pinch zoom helpers", () => {
  it("zooms in for negative wheel deltas and out for positive ones", () => {
    expect(zoomFromWheel(1, -10)).toBeGreaterThan(1);
    expect(zoomFromWheel(1, 10)).toBeLessThan(1);
    expect(zoomFromWheel(1, 0)).toBe(1);
  });

  it("limits a single large wheel jump and stays in range", () => {
    expect(zoomFromWheel(1, -10000)).toBeCloseTo(Math.exp(0.2));
    expect(zoomFromWheel(5, -100)).toBe(5);
    expect(zoomFromWheel(0.25, 100)).toBe(0.25);
  });

  it("keeps the point under the pointer in place", () => {
    // Point 600px into the content, pointer 200px from the edge, zoom doubles.
    expect(anchoredScroll(600, 200, 2)).toBe(1000);
    expect(anchoredScroll(100, 300, 0.5)).toBe(0);
  });
});

describe("book view", () => {
  it("fits one page or two pages into the window", () => {
    const page = { width: 600, height: 800 };
    expect(fitViewZoom({ width: 2000, height: 832 }, page, 1)).toBe(1);
    expect(fitViewZoom({ width: 2000, height: 832 }, page, 2)).toBe(1);
    expect(fitViewZoom({ width: 662, height: 2000 }, page, 2)).toBeCloseTo(0.5);
  });
  it("gives both pages of a row the same place, whatever their height", () => {
    const rows = bookOffsets([
      { top: 0, bottom: 100 },
      { top: 20, bottom: 80 },
      { top: 120, bottom: 220 },
    ]);
    expect(rows).toEqual([
      { top: 0, bottom: 100 },
      { top: 0, bottom: 100 },
      { top: 120, bottom: 220 },
    ]);
  });
});

describe("search box size", () => {
  it("keeps a usable size", () => {
    expect(clampSearchSize({ width: 10, list: 5000 })).toEqual({ width: 260, list: 700 });
    expect(clampSearchSize({})).toEqual({ width: 320, list: 240 });
  });
});
