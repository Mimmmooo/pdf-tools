import { loadPdf } from "../pdfjs";

/** Which edges of a page (as it is shown) are dark, so text there must be light. */
export interface DarkEdges {
  top: boolean;
  bottom: boolean;
}

/** Whether RGBA pixels are dark on average. Transparent pixels count as white paper. */
export function isDarkArea(data: ArrayLike<number>): boolean {
  let total = 0;
  let count = 0;
  for (let index = 0; index + 3 < data.length; index += 4) {
    const alpha = data[index + 3] / 255;
    const luma = 0.299 * data[index] + 0.587 * data[index + 1] + 0.114 * data[index + 2];
    total += luma * alpha + 255 * (1 - alpha);
    count += 1;
  }
  return count > 0 && total / count < 110;
}

/**
 * For each chosen page (`choosePages` gets the page count), whether the band along its top and bottom edge (`depth` points deep) is
 * dark: slides and designed reports often have a dark page, where dark page numbers would vanish.
 */
export async function darkPageEdges(
  bytes: Uint8Array,
  choosePages: (pageCount: number) => number[],
  depth: number,
): Promise<Record<number, DarkEdges>> {
  const loaded = await loadPdf(bytes);
  const result: Record<number, DarkEdges> = {};
  const canvas = document.createElement("canvas");
  try {
    for (const number of choosePages(loaded.pdf.numPages)) {
      const page = await loaded.pdf.getPage(number);
      const scale = 0.25;
      const viewport = page.getViewport({ scale });
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) break;
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: context, viewport }).promise;
      const band = Math.max(1, Math.min(canvas.height, Math.round(depth * scale)));
      result[number] = {
        top: isDarkArea(context.getImageData(0, 0, canvas.width, band).data),
        bottom: isDarkArea(context.getImageData(0, canvas.height - band, canvas.width, band).data),
      };
    }
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    await loaded.destroy();
  }
  return result;
}
