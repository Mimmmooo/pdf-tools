import { describe, expect, it } from "vitest";
import { getInitialDarkMode } from "../src/theme";
import { isPdfFile } from "../src/pdfFiles";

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
