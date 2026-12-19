import { describe, expect, it } from "vitest";
import { describePaper, describeSize, parsePdfDate } from "../src/lib/documentDetails";
import { paperSize } from "../src/lib/printPdf";

describe("document details", () => {
  it("names common paper sizes", () => {
    expect(describePaper(595.28, 841.89)).toBe("A4, 210 × 297 mm");
    expect(describePaper(792, 612)).toBe("Letter landscape, 279 × 216 mm");
    expect(describePaper(100, 100)).toBe("35 × 35 mm");
  });

  it("writes file sizes", () => {
    expect([12, 45_600, 2_340_000].map(describeSize)).toEqual(["12 bytes", "46 kB", "2.3 MB"]);
  });

  it("reads PDF dates", () => {
    const iso = (value: string) => parsePdfDate(value)?.toISOString();
    expect(iso("D:20261219230400+06'00'")).toBe("2026-12-19T17:04:00.000Z");
    expect(iso("D:20261219230400Z")).toBe("2026-12-19T23:04:00.000Z");
    expect(parsePdfDate("D:2026")?.getFullYear()).toBe(2026);
    expect(parsePdfDate("yesterday")).toBeNull();
    expect(parsePdfDate(undefined)).toBeNull();
  });
});

describe("printing", () => {
  it("puts every page on upright paper", () => {
    expect(paperSize({ width: 960, height: 540 })).toEqual({ width: 540, height: 960 });
    expect(paperSize({ width: 595, height: 842 })).toEqual({ width: 595, height: 842 });
  });
});
