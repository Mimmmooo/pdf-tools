import { describe, expect, it } from "vitest";
import { getInitialDarkMode } from "../src/theme";
import { isPdfFile, isPdfPath } from "../src/pdfFiles";
import { findTextMatches } from "../src/pdfSearch";

describe("getInitialDarkMode", () => {
  it("uses the saved dark preference", () => {
    expect(getInitialDarkMode("dark", false)).toBe(true);
  });

  it("uses the saved light preference", () => {
    expect(getInitialDarkMode("light", true)).toBe(false);
  });

  it("follows the system preference when no choice is saved", () => {
    expect(getInitialDarkMode(null, true)).toBe(true);
    expect(getInitialDarkMode(null, false)).toBe(false);
  });

  it("ignores an unknown saved preference", () => {
    expect(getInitialDarkMode("unknown", true)).toBe(true);
  });
});

describe("isPdfFile", () => {
  it("accepts a PDF extension and PDF MIME type", () => {
    expect(isPdfFile("report.pdf", "application/pdf")).toBe(true);
  });

  it("accepts a PDF extension when the platform omits the MIME type", () => {
    expect(isPdfFile("report.PDF", "")).toBe(true);
  });

  it("rejects files without a PDF extension", () => {
    expect(isPdfFile("report.txt", "application/pdf")).toBe(false);
  });

  it("rejects a PDF extension with a conflicting MIME type", () => {
    expect(isPdfFile("report.pdf", "image/png")).toBe(false);
  });
});

describe("isPdfPath", () => {
  it("accepts PDF paths from the desktop file-drop event", () => {
    expect(isPdfPath("/home/user/Documents/report.pdf")).toBe(true);
    expect(isPdfPath("C:\\Users\\User\\report.PDF")).toBe(true);
  });

  it("rejects non-PDF paths", () => {
    expect(isPdfPath("/home/user/Documents/report.txt")).toBe(false);
  });
});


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
