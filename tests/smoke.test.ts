import { describe, expect, it } from "vitest";
import { getInitialDarkMode } from "../src/theme";
import { isPdfFile, isPdfPath } from "../src/pdfFiles";
import { findTextMatches } from "../src/pdfSearch";
import {
  compareVersions,
  detectPlatform,
  findPlatformAsset,
  recordVersionChange,
  readUpdateHistory,
  UPDATE_HISTORY_KEY,
  INSTALLED_VERSION_KEY,
} from "../src/updateManager";
import { PDFDocument } from "pdf-lib";
import {
  addPageNumbers,
  addTextAnnotation,
  addWatermark,
} from "../src/pdfAnnotations";
import {
  fillPdfFormField,
  fillPdfFormFields,
  flattenPdfForm,
  listPdfFormFields,
} from "../src/pdfForms";
import { removePdfMetadata } from "../src/pdfSecurity";
import { imagesToPdf } from "../src/pdfConvert";
import {
  deletePdfPages,
  extractPdfPages,
  mergePdfs,
  reorderPdfPages,
  rotatePdfPage,
} from "../src/pdfOperations";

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
    expect(
      findTextMatches("PDF tools help with PDF files", "pdf", 2),
    ).toHaveLength(2);
  });

  it("normalizes whitespace before matching", () => {
    expect(
      findTextMatches("Search   across\nlines", "across lines", 4),
    ).toHaveLength(1);
  });

  it("returns no matches for blank queries or missing text", () => {
    expect(findTextMatches("Some text", "  ", 1)).toEqual([]);
    expect(findTextMatches("Some text", "missing", 1)).toEqual([]);
  });

  it("respects the maximum result count", () => {
    expect(findTextMatches("pdf pdf pdf pdf", "pdf", 1, 2)).toHaveLength(2);
  });
});


async function createTestPdf(pageCount: number): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  for (let index = 0; index < pageCount; index += 1) {
    document.addPage([300 + index * 10, 400]);
  }
  return document.save();
}

describe("PDF page operations", () => {
  it("merges multiple PDFs in order", async () => {
    const merged = await mergePdfs([
      await createTestPdf(2),
      await createTestPdf(3),
    ]);
    const result = await PDFDocument.load(merged);
    expect(result.getPageCount()).toBe(5);
  });

  it("requires at least two documents to merge", async () => {
    await expect(mergePdfs([await createTestPdf(1)])).rejects.toThrow(
      "at least two",
    );
  });

  it("extracts selected pages in the requested order", async () => {
    const source = await createTestPdf(3);
    const extracted = await extractPdfPages(source, [3, 1]);
    const result = await PDFDocument.load(extracted);
    expect(result.getPageCount()).toBe(2);
    expect(result.getPage(0).getWidth()).toBe(320);
    expect(result.getPage(1).getWidth()).toBe(300);
  });

  it("deletes selected pages without changing remaining order", async () => {
    const source = await createTestPdf(4);
    const updated = await deletePdfPages(source, [2, 4]);
    const result = await PDFDocument.load(updated);
    expect(result.getPageCount()).toBe(2);
    expect(result.getPage(0).getWidth()).toBe(300);
    expect(result.getPage(1).getWidth()).toBe(320);
  });

  it("does not allow deleting every page", async () => {
    await expect(
      deletePdfPages(await createTestPdf(2), [1, 2]),
    ).rejects.toThrow(
      "at least one page",
    );
  });

  it("reorders every page exactly once", async () => {
    const updated = await reorderPdfPages(await createTestPdf(3), [3, 1, 2]);
    const result = await PDFDocument.load(updated);
    expect(result.getPage(0).getWidth()).toBe(320);
    expect(result.getPage(1).getWidth()).toBe(300);
    expect(result.getPage(2).getWidth()).toBe(310);
  });

  it("rejects an incomplete page order", async () => {
    await expect(
      reorderPdfPages(await createTestPdf(3), [1, 2]),
    ).rejects.toThrow("every page exactly once");
  });

  it("rotates a selected page by a right angle", async () => {
    const updated = await rotatePdfPage(await createTestPdf(2), 2, 90);
    const result = await PDFDocument.load(updated);
    expect(result.getPage(1).getRotation().angle).toBe(90);
    expect(result.getPage(0).getRotation().angle).toBe(0);
  });

  it("rejects page numbers outside the document", async () => {
    await expect(
      extractPdfPages(await createTestPdf(2), [3]),
    ).rejects.toThrow("between 1 and 2");
  });
});


describe("PDF annotations", () => {
  it("adds page numbers without changing the page count", async () => {
    const source = await createTestPdf(3);
    const updated = await addPageNumbers(source);
    const result = await PDFDocument.load(updated);
    expect(result.getPageCount()).toBe(3);
    expect(updated.byteLength).toBeGreaterThan(source.byteLength);
  });

  it("adds a watermark to all pages", async () => {
    const source = await createTestPdf(2);
    const updated = await addWatermark(source, "CONFIDENTIAL");
    const result = await PDFDocument.load(updated);
    expect(result.getPageCount()).toBe(2);
    expect(updated.byteLength).toBeGreaterThan(source.byteLength);
  });

  it("rejects an empty watermark", async () => {
    await expect(addWatermark(await createTestPdf(1), "  ")).rejects.toThrow(
      "watermark text",
    );
  });

  it("adds a text annotation to the requested page", async () => {
    const updated = await addTextAnnotation(
      await createTestPdf(2),
      2,
      "Review this section",
    );
    const result = await PDFDocument.load(updated);
    expect(result.getPageCount()).toBe(2);
    expect(updated.byteLength).toBeGreaterThan(0);
  });

  it("rejects annotation text for an invalid page", async () => {
    await expect(
      addTextAnnotation(await createTestPdf(1), 2, "Note"),
    ).rejects.toThrow("between 1 and 1");
  });
});


describe("PDF forms", () => {
  async function createFormPdf(): Promise<Uint8Array> {
    const document = await PDFDocument.create();
    const page = document.addPage([400, 500]);
    const form = document.getForm();
    form.createTextField("contact.name").addToPage(page, {
      x: 40,
      y: 400,
      width: 220,
      height: 24,
    });
    form.createCheckBox("contact.consent").addToPage(page, {
      x: 40,
      y: 350,
      width: 18,
      height: 18,
    });
    return document.save();
  }

  it("discovers text and checkbox fields", async () => {
    const fields = await listPdfFormFields(await createFormPdf());
    expect(fields).toEqual([
      { name: "contact.name", type: "text", options: [], value: "" },
      {
        name: "contact.consent",
        type: "checkbox",
        options: [],
        value: "false",
      },
    ]);
  });

  it("fills text fields and checks checkboxes", async () => {
    let bytes = await createFormPdf();
    bytes = await fillPdfFormFields(bytes, {
      "contact.name": "Ada Lovelace",
      "contact.consent": "true",
    });
    const document = await PDFDocument.load(bytes);
    const form = document.getForm();
    expect(form.getTextField("contact.name").getText()).toBe("Ada Lovelace");
    expect(form.getCheckBox("contact.consent").isChecked()).toBe(true);
  });

  it("can flatten form fields", async () => {
    const flattened = await flattenPdfForm(await createFormPdf());
    const document = await PDFDocument.load(flattened);
    expect(document.getForm().getFields()).toHaveLength(0);
  });

  it("rejects unsupported field types", async () => {
    const document = await PDFDocument.create();
    const page = document.addPage();
    document.getForm().createButton("submit").addToPage("Submit", page, {
      x: 20,
      y: 20,
      width: 80,
      height: 24,
    });
    await expect(
      fillPdfFormField(await document.save(), "submit", "go"),
    ).rejects.toThrow("cannot be edited");
  });
});


describe("PDF metadata sanitization", () => {
  it("removes document information metadata", async () => {
    const document = await PDFDocument.create();
    document.addPage();
    document.setTitle("Private title");
    document.setAuthor("Private author");
    document.setSubject("Private subject");
    const sanitized = await removePdfMetadata(await document.save());
    const result = await PDFDocument.load(sanitized);
    expect(result.getTitle()).toBeUndefined();
    expect(result.getAuthor()).toBeUndefined();
    expect(result.getSubject()).toBeUndefined();
  });
});


describe("image to PDF conversion", () => {
  it("creates a PDF page for each PNG image", async () => {
    const png = Uint8Array.from(
      atob(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==",
      ),
      (character) => character.charCodeAt(0),
    );
    const converted = await imagesToPdf([
      { name: "pixel.png", mimeType: "image/png", bytes: png },
    ]);
    const result = await PDFDocument.load(converted);
    expect(result.getPageCount()).toBe(1);
  });

  it("rejects an empty image selection", async () => {
    await expect(imagesToPdf([])).rejects.toThrow("at least one");
  });

  it("rejects unsupported image formats", async () => {
    await expect(
      imagesToPdf([
        {
          name: "animation.gif",
          mimeType: "image/gif",
          bytes: new Uint8Array([1, 2, 3]),
        },
      ]),
    ).rejects.toThrow("not a supported");
  });
});


describe("release update manager", () => {
  it("compares stable and prerelease versions using SemVer ordering", () => {
    expect(compareVersions("v1.2.0", "1.1.9")).toBe(1);
    expect(compareVersions("1.2.0", "1.2.0")).toBe(0);
    expect(compareVersions("1.2.0-beta.2", "1.2.0-beta.10")).toBe(-1);
    expect(compareVersions("1.2.0", "1.2.0-rc.1")).toBe(1);
  });

  it("rejects malformed release versions", () => {
    expect(() => compareVersions("latest", "1.0.0")).toThrow(
      "Invalid version",
    );
  });

  it("chooses the installer matching the current platform", () => {
    const release = {
      tag_name: "v1.0.0",
      name: "PDF Studio 1.0.0",
      body: null,
      published_at: null,
      html_url: "https://github.com/Mimmmooo/pdf-tools/releases/tag/v1.0.0",
      prerelease: false,
      draft: false,
      assets: [
        {
          name: "PDF-Studio-setup.exe",
          browser_download_url: "https://example.test/setup.exe",
        },
        {
          name: "PDF-Studio.msi",
          browser_download_url: "https://example.test/setup.msi",
        },
        {
          name: "PDF-Studio.dmg",
          browser_download_url: "https://example.test/setup.dmg",
        },
      ],
    };
    expect(findPlatformAsset(release, "windows")?.name).toBe("PDF-Studio.msi");
    expect(findPlatformAsset(release, "macos")?.name).toBe("PDF-Studio.dmg");
    expect(detectPlatform("Mozilla Windows NT")).toBe("windows");
    expect(detectPlatform("Mozilla Macintosh")).toBe("macos");
  });

  it("records successful upgrades and downgrades locally", () => {
    const values = new Map<string, string>([
      [INSTALLED_VERSION_KEY, "1.2.0"],
    ]);
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    };

    const record = recordVersionChange(
      storage,
      "1.1.0",
      "2026-11-26T00:00:00.000Z",
    );
    expect(record?.kind).toBe("rolled-back");
    expect(record?.fromVersion).toBe("1.2.0");
    expect(record?.toVersion).toBe("1.1.0");
    expect(readUpdateHistory(storage)).toEqual([record]);
    expect(values.get(INSTALLED_VERSION_KEY)).toBe("1.1.0");
    expect(values.has(UPDATE_HISTORY_KEY)).toBe(true);
  });
});
