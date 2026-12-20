import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { isEncryptedPdf } from "../src/lib/pdf/encryption";

const bytes = (text: string) => new TextEncoder().encode(text);

describe("encrypted PDFs", () => {
  it("finds the /Encrypt entry of a trailer or cross-reference stream", () => {
    expect(
      isEncryptedPdf(bytes("%PDF-1.7\ntrailer\n<< /Size 9 /Encrypt 8 0 R /Root 1 0 R >>")),
    ).toBe(true);
    expect(
      isEncryptedPdf(
        bytes("%PDF-1.7\n5 0 obj\n<< /Type /XRef /Encrypt << /Filter /Standard >> >>"),
      ),
    ).toBe(true);
  });

  it("finds it early in a long file, as linearized PDFs have it", () => {
    const start = bytes("%PDF-1.7\ntrailer << /Encrypt 3 0 R >>\n");
    const file = new Uint8Array(start.length + 200_000);
    file.set(start);
    expect(isEncryptedPdf(file)).toBe(true);
  });

  it("finds it in the middle of a large file, also across the edge of two chunks", () => {
    const entry = bytes("trailer << /Encrypt 3 0 R >>");
    for (const at of [3 * 1024 * 1024, 4 * 1024 * 1024 - 10]) {
      const file = new Uint8Array(9 * 1024 * 1024);
      file.set(entry, at);
      expect(isEncryptedPdf(file)).toBe(true);
    }
  });

  it("does not take ordinary PDFs for encrypted ones", async () => {
    const document = await PDFDocument.create();
    document.addPage();
    expect(isEncryptedPdf(await document.save())).toBe(false);
    expect(isEncryptedPdf(bytes("%PDF-1.4\n(the word /Encrypt in text)"))).toBe(false);
  });
});
