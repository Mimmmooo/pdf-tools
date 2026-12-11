import { describe, expect, it } from "vitest";
import { isPdfFile, isPdfPath } from "./pdfFiles";

describe("isPdfFile", () => {
  it("accepts PDF extensions regardless of extension casing", () => {
    expect(isPdfFile("document.PDF", "application/pdf")).toBe(true);
  });

  it("accepts an empty MIME type when the extension is PDF", () => {
    expect(isPdfFile("document.pdf", "")).toBe(true);
  });

  it("accepts MIME types with parameters and case differences", () => {
    expect(isPdfFile("document.pdf", "Application/PDF; charset=binary")).toBe(true);
  });

  it("trims whitespace around the MIME type", () => {
    expect(isPdfFile("document.pdf", " application/pdf ")).toBe(true);
  });

  it("rejects non-PDF MIME types even when the extension is PDF", () => {
    expect(isPdfFile("document.pdf", "text/plain")).toBe(false);
  });

  it("rejects non-PDF extensions even when the MIME type is PDF", () => {
    expect(isPdfFile("document.txt", "application/pdf")).toBe(false);
  });
});

describe("isPdfPath", () => {
  it("accepts PDF paths regardless of extension casing", () => {
    expect(isPdfPath("C:\\documents\\report.PDF")).toBe(true);
  });

  it("rejects paths without a PDF extension", () => {
    expect(isPdfPath("/documents/report.pdf.exe")).toBe(false);
  });
});
