import { describe, expect, it } from "vitest";
import { formatPageRanges, parsePageRanges } from "../src/lib/pdf/pdfPageRanges";

describe("parsePageRanges", () => {
  it("expands individual pages and ranges", () => {
    expect(parsePageRanges("1, 3-5, 8", 10)).toEqual([1, 3, 4, 5, 8]);
  });

  it("preserves selection order and removes duplicates", () => {
    expect(parsePageRanges("5, 2-4, 3, 1", 5)).toEqual([5, 2, 3, 4, 1]);
  });

  it("accepts whitespace around range separators", () => {
    expect(parsePageRanges("2 - 4", 4)).toEqual([2, 3, 4]);
  });

  it("rejects blank and malformed selections", () => {
    expect(() => parsePageRanges(" ", 5)).toThrow("at least one");
    expect(() => parsePageRanges("1,,3", 5)).toThrow("Invalid page selection");
    expect(() => parsePageRanges("all", 5)).toThrow("Invalid page selection");
    expect(() => parsePageRanges("1-2-3", 5)).toThrow("Invalid page selection");
  });

  it("rejects zero, reversed, and out-of-document ranges", () => {
    expect(() => parsePageRanges("0", 5)).toThrow("start at 1");
    expect(() => parsePageRanges("4-2", 5)).toThrow("reversed");
    expect(() => parsePageRanges("2-6", 5)).toThrow("exceeds");
  });

  it("requires a positive integer page count", () => {
    expect(() => parsePageRanges("1", 0)).toThrow("positive integer");
    expect(() => parsePageRanges("1", 1.5)).toThrow("positive integer");
  });
});

describe("formatPageRanges", () => {
  it("compresses consecutive pages and sorts unique values", () => {
    expect(formatPageRanges([5, 1, 2, 3, 3, 8, 10, 11])).toBe("1-3, 5, 8, 10-11");
  });

  it("returns an empty string for an empty selection", () => {
    expect(formatPageRanges([])).toBe("");
  });

  it("rejects zero and non-integer page numbers", () => {
    expect(() => formatPageRanges([1, 0])).toThrow("positive safe integers");
    expect(() => formatPageRanges([1, 2.5])).toThrow("positive safe integers");
  });
});
