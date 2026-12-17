import { describe, expect, it } from "vitest";
import {
  fileNameFromPath,
  formatFileSize,
  isPdfFile,
  isPdfPath,
  looksLikePdf,
} from "../src/lib/pdf/pdfFiles";

const encode = (text: string) => new TextEncoder().encode(text);

describe("isPdfFile MIME normalization", () => {
  it("accepts MIME types with parameters and case differences", () => {
    expect(isPdfFile("document.pdf", "Application/PDF; charset=binary")).toBe(true);
    expect(isPdfFile("document.pdf", " application/pdf ")).toBe(true);
  });

  it("rejects non-PDF MIME types", () => {
    expect(isPdfFile("document.pdf", "text/plain")).toBe(false);
  });
});

describe("isPdfPath", () => {
  it("rejects a disguised executable", () => {
    expect(isPdfPath("/documents/report.pdf.exe")).toBe(false);
  });
});

describe("looksLikePdf", () => {
  it("finds the PDF header at the start or after a few junk bytes", () => {
    expect(looksLikePdf(encode("%PDF-1.7\n"))).toBe(true);
    expect(looksLikePdf(encode("\uFEFF junk %PDF-1.4"))).toBe(true);
  });

  it("rejects other content and headers beyond the first kilobyte", () => {
    expect(looksLikePdf(encode("hello world"))).toBe(false);
    expect(looksLikePdf(new Uint8Array())).toBe(false);
    expect(looksLikePdf(encode(`${" ".repeat(2048)}%PDF-1.4`))).toBe(false);
  });
});

describe("fileNameFromPath", () => {
  it("handles Windows and POSIX separators", () => {
    expect(fileNameFromPath("C:\\Users\\me\\report.pdf")).toBe("report.pdf");
    expect(fileNameFromPath("/home/me/বই.pdf")).toBe("বই.pdf");
    expect(fileNameFromPath("plain.pdf")).toBe("plain.pdf");
  });
});

describe("formatFileSize", () => {
  it("uses readable units", () => {
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(2048)).toBe("2.0 KB");
    expect(formatFileSize(5 * 1024 * 1024)).toBe("5.00 MB");
  });
});
