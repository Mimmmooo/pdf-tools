import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadGoogleFonts, LOOK_ALIKES, looksLike, matchesFont } from "../src/lib/fontNames";
import { flatten, toHex } from "../src/lib/pickColor";
import { ERASER_SIZES, STROKE_WIDTHS } from "../src/components/editor/tools";

describe("font names", () => {
  it("finds an open font by the name of the font it looks like", () => {
    expect(looksLike("Carlito")).toContain("Calibri");
    expect(matchesFont("calib", ["Carlito", ...looksLike("Carlito")])).toBe(true);
    expect(matchesFont("slab roboto", ["Roboto Slab"])).toBe(true);
    expect(matchesFont("roboto mono", ["Roboto Slab"])).toBe(false);
  });

  it("names only look-alikes that come with the app", () => {
    const squash = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
    const here = new Set(readdirSync("src-tauri/fonts").map(squash));
    const missing = Object.values(LOOK_ALIKES).filter((name) => !here.has(squash(name)));
    expect(missing).toEqual([]);
  });

  it("lists the fonts of Google Docs with their kinds", async () => {
    const fonts = await loadGoogleFonts();
    expect(fonts.length).toBeGreaterThan(1500);
    expect(fonts.every(({ name, kind }) => name && kind)).toBe(true);
    expect(fonts.find(({ name }) => name === "Hind Siliguri")?.bangla).toBe(true);
  });
});

describe("picked colours", () => {
  it("reads what the pickers give", () => {
    expect(toHex("#A1B2C3")).toBe("#a1b2c3");
    expect(toHex("rgb(1, 2, 255)")).toBe("#0102ff");
    expect(toHex("none")).toBeNull();
  });

  it("mixes see-through colours as they look", () => {
    expect(flatten([[255, 0, 0, 1]])).toBe("#ff0000");
    expect(flatten([[0, 0, 0, 0.5]])).toBe("#808080");
    expect(flatten([[255, 255, 0, 0.5], [0, 0, 255, 1]])).toBe("#808080"); // prettier-ignore
  });

  it("offers widths from narrow to wide", () => {
    for (const sizes of [STROKE_WIDTHS, ERASER_SIZES]) {
      expect([...sizes]).toEqual([...sizes].sort((a, b) => a - b));
    }
  });
});
