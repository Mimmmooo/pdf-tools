import { loadPdf } from "./pdfjs";
import type { PDFDocumentProxy } from "./pdfjs";
import { currentSystem } from "./changelog";
import { printWindow } from "./platform";

/** Sharp on paper, and small enough for long documents. */
const PRINT_DPI = 200;
/** The system may still be reading the sheets for a while after its window has closed. */
const KEEP_TIME = 60_000;

let removeSheets: (() => void) | null = null;

/** Size of the paper, always upright: sideways pages are turned, as printers expect. */
export const paperSize = ({ width, height }: { width: number; height: number }) => ({
  width: Math.min(width, height),
  height: Math.max(width, height),
});

async function drawSheet(pdf: PDFDocumentProxy, pageNumber: number): Promise<Blob> {
  const page = await pdf.getPage(pageNumber);
  const { width, height } = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({
    scale: PRINT_DPI / 72,
    rotation: (page.rotate + (width > height ? 90 : 0)) % 360,
  });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The page could not be drawn.");
  await page.render({ canvasContext: context, viewport, intent: "print" }).promise;
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.92),
  );
  // Gives the memory back at once, which matters for hundreds of pages.
  canvas.width = 0;
  page.cleanup();
  if (!blob) throw new Error("The page could not be drawn.");
  return blob;
}

/**
 * Print a PDF where the system cannot do it by itself (see `printsPdfs`): its pages are drawn as pictures, put in the window where only the printer sees
 * them (`.print-sheets` in styles.css), and handed to the system's print window.
 */
export async function printPdf(
  source: PDFDocumentProxy | Uint8Array,
  onProgress: (page: number, count: number) => void,
  signal: AbortSignal,
): Promise<void> {
  removeSheets?.();
  const loaded = source instanceof Uint8Array ? await loadPdf(source) : null;
  const pdf = loaded?.pdf ?? (source as PDFDocumentProxy);
  const sheets = document.createElement("div");
  // The web view of Linux does not tell the page how tall the paper is.
  sheets.className = `print-sheets${currentSystem() === "Linux" ? " is-any-paper" : ""}`;
  const addresses: string[] = [];
  const remove = () => {
    sheets.remove();
    addresses.forEach((address) => URL.revokeObjectURL(address));
    if (removeSheets === remove) removeSheets = null;
  };
  try {
    const first = (await pdf.getPage(1)).getViewport({ scale: 1 });
    const paper = paperSize(first);
    const style = document.createElement("style");
    style.textContent = `@page { margin: 0; size: ${paper.width}pt ${paper.height}pt; }`;
    sheets.append(style);
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      if (signal.aborted) return remove();
      onProgress(pageNumber, pdf.numPages);
      const address = URL.createObjectURL(await drawSheet(pdf, pageNumber));
      addresses.push(address);
      const picture = new Image();
      picture.src = address;
      await picture.decode();
      const sheet = document.createElement("div");
      sheet.append(picture);
      sheets.append(sheet);
    }
    if (signal.aborted) return remove();
    document.body.append(sheets);
    removeSheets = remove;
    await printWindow();
    // The print window blocks the app, so the next click or key comes after it.
    const onReturn = () => {
      window.removeEventListener("pointerdown", onReturn, true);
      window.removeEventListener("keydown", onReturn, true);
      window.setTimeout(remove, KEEP_TIME);
    };
    window.addEventListener("pointerdown", onReturn, true);
    window.addEventListener("keydown", onReturn, true);
  } catch (error) {
    remove();
    throw error;
  } finally {
    await loaded?.destroy();
  }
}
