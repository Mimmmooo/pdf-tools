import { officeConvert } from "../platform";
import { blocksToDocx, blocksToOdt, blocksToPdf, docxToBlocks, textToBlocks } from "./basicOffice";
import { baseName, extensionOf, inputKind, pageFileName } from "./formats";
import type { FromPdfFormat } from "./formats";
import { imagesToPdf } from "./imagesToPdf";
import type { ImagePageOptions, PdfImage } from "./imagesToPdf";
import type { ScanStyle } from "../pictures/scanPhoto";
import type { Squeeze } from "../pdf/compressPdf";
import { extractTextLines, renderPagesToImages, toPdfImages } from "./pdfExport";
import { readPagesForWord } from "./pdfToWord";
import { fixPdfImport } from "./docxExact";
import { setDocxPageColor } from "./docxPageColor";
import { buildWordHtml, documentBackground } from "./wordLayout";
import { logError } from "../log";
import { makeSearchable } from "../ocr/searchablePdf";
import { toBlocks, toHtml, toMarkdown, toPlainText } from "./textLayout";

export interface OutputFile {
  name: string;
  bytes: Uint8Array;
}

export type Progress = (message: string) => void;

/**
 * "flow" rebuilds the document as editable paragraphs, headings, lists, tables and pictures;
 * "exact" places every line where it was on the page (harder to edit).
 */
export type WordLayout = "flow" | "exact";

const encode = (text: string) => new TextEncoder().encode(text);

/** Convert one document (not an image) to PDF with LibreOffice. */
export async function documentToPdf(bytes: Uint8Array, name: string): Promise<OutputFile> {
  if (inputKind(name) !== "office") throw new Error(`${name} cannot be converted to PDF.`);
  return { name: `${baseName(name)}.pdf`, bytes: await officeConvert(bytes, name, "pdf") };
}

/** The text of a .docx or .txt file as a PDF, without LibreOffice. */
export async function basicDocumentToPdf(bytes: Uint8Array, name: string): Promise<OutputFile> {
  const extension = extensionOf(name);
  if (extension !== "docx" && extension !== "txt") {
    throw new Error(`${name} needs LibreOffice to be converted.`);
  }
  const blocks = extension === "docx" ? await docxToBlocks(bytes) : textToBlocks(bytes);
  const title = baseName(name);
  return { name: `${title}.pdf`, bytes: await blocksToPdf(blocks, title) };
}

/** Images (in order) to one PDF. */
export async function imageFilesToPdf(
  files: Array<{ name: string; bytes: Uint8Array }>,
  options: ImagePageOptions,
  outputName: string,
  /** Write the text of the pictures into the PDF, so it can be selected in every program. */
  searchable?: { progress: Progress },
  /** Make photos of pages look like scans, in this style. */
  scan?: ScanStyle,
): Promise<OutputFile> {
  const images: PdfImage[] = [];
  for (const [index, file] of files.entries()) {
    try {
      if (scan) {
        searchable?.progress(`Making a scan of ${file.name} (${index + 1} of ${files.length})…`);
        const { scanToPdfImages } = await import("./scanImages");
        images.push(...(await scanToPdfImages(file.bytes, scan)));
      } else images.push(...(await toPdfImages(file.bytes)));
    } catch (error) {
      throw new Error(`${file.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const bytes = await imagesToPdf(images, options);
  if (!searchable) return { name: outputName, bytes };
  try {
    const result = await makeSearchable(bytes, (done, total) =>
      searchable.progress(`Reading the text: picture ${done} of ${total}…`),
    );
    return { name: outputName, bytes: result.bytes };
  } catch (error) {
    // The pictures are what matters; the app reads them again when it shows them.
    logError("Reading the text of the pictures failed:", error);
    return { name: outputName, bytes };
  }
}

/** Convert a PDF to another format. Images give one file per page. */
export async function convertFromPdf(
  bytes: Uint8Array,
  name: string,
  format: FromPdfFormat,
  options: {
    dpi: number;
    wordLayout?: WordLayout;
    /** Make Word files without LibreOffice. */
    basic?: boolean;
    /** How much smaller a PDF is made. */
    squeeze?: Squeeze;
  },
  progress: Progress = () => undefined,
): Promise<OutputFile[]> {
  const base = baseName(name);
  switch (format) {
    case "docx":
    case "odt":
      if (options.basic) {
        progress("Reading the text…");
        const blocks = toBlocks(await extractTextLines(bytes));
        if (blocks.length === 0) throw new Error("This PDF has no text to put in a document.");
        return [
          {
            name: `${base}.${format}`,
            bytes: format === "odt" ? await blocksToOdt(blocks) : await blocksToDocx(blocks),
          },
        ];
      }
      if (options.wordLayout !== "exact") {
        const pages = await readPagesForWord(bytes, (done, total) =>
          progress(`Reading page ${done} of ${total}…`),
        );
        progress("Creating the document…");
        const html = encode(buildWordHtml(pages, base));
        let document = await officeConvert(html, `${base}.html`, format);
        // Coloured pages (exported slides, designed reports) keep their colour in Word.
        const background = documentBackground(pages);
        if (background && format === "docx") {
          document = await setDocxPageColor(document, background);
        }
        return [{ name: `${base}.${format}`, bytes: document }];
      }
      progress("Converting with LibreOffice…");
      {
        const document = await officeConvert(bytes, `${base}.pdf`, format);
        return [{ name: `${base}.${format}`, bytes: await fixPdfImport(document) }];
      }
    case "pptx":
      progress("Converting with LibreOffice…");
      return [
        {
          name: `${base}.${format}`,
          bytes: await fixPdfImport(await officeConvert(bytes, `${base}.pdf`, format)),
        },
      ];
    case "png":
    case "jpg":
    case "webp":
    case "tiff":
    case "bmp":
    case "gif": {
      const images = await renderPagesToImages(bytes, format, options.dpi, (done, total) =>
        progress(`Rendering page ${done} of ${total}…`),
      );
      return images.map((image, index) => ({
        name: pageFileName(base, index, images.length, format),
        bytes: image,
      }));
    }
    case "pdf": {
      const { compressPdf } = await import("../pdf/compressPdf");
      const { bytes: smaller } = await compressPdf(
        bytes,
        options.squeeze ?? "balanced",
        (done, total) => progress(`Making picture ${done} of ${total} smaller…`),
      );
      return [{ name: `${base} (smaller).pdf`, bytes: smaller }];
    }
    case "txt":
    case "md":
    case "html": {
      const pages = await extractTextLines(bytes, (done, total) =>
        progress(`Reading page ${done} of ${total}…`),
      );
      if (pages.every((lines) => lines.length === 0)) {
        throw new Error("No text was found in this PDF. Try converting it to images.");
      }
      const text =
        format === "txt"
          ? toPlainText(pages)
          : format === "md"
            ? toMarkdown(pages)
            : toHtml(pages, base);
      return [{ name: `${base}.${format}`, bytes: encode(text) }];
    }
  }
}
