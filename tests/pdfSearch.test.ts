import { describe, expect, it } from "vitest";
import { findTextMatches } from "../src/pdfSearch";

describe("findTextMatches", () => {
  it("finds case-insensitive matches and returns page snippets", () => {
    expect(findTextMatches("The PDF Studio guide", "pdf", 3)).toEqual([
      { page: 3, snippet: "The PDF Studio guide" },
    ]);
  });

  it("finds multiple matches on one page", () => {
    expect(findTextMatches("PDF tools help with PDF files", "pdf", 2)).toHaveLength(2);
  });

  it("normalizes whitespace before matching", () => {
    expect(findTextMatches("Search   across\nlines", "across lines", 4)).toHaveLength(1);
  });

  it("returns no matches for blank queries or missing text", () => {
    expect(findTextMatches("Some text", "  ", 1)).toEqual([]);
    expect(findTextMatches("Some text", "missing", 1)).toEqual([]);
  });

  it("respects the maximum result count", () => {
    expect(findTextMatches("pdf pdf pdf pdf", "pdf", 1, 2)).toHaveLength(2);
  });
});
