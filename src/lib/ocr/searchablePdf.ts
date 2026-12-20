import { loadPdf } from "../pdfjs";
import { writePictureText } from "../pdf/pdfTextLayer";
import type { PlacedWord } from "../pdf/pdfTextLayer";
import { eachPage } from "../convert/readPages";
import { placeWords, readPictureText } from "./pictureText";

/**
 * The PDF with the text of its pictures written over them, invisibly, so it can be selected and
 * searched in every PDF program. `words` is how many were found.
 */
export async function makeSearchable(
  bytes: Uint8Array,
  onProgress?: (done: number, total: number) => void,
): Promise<{ bytes: Uint8Array; words: number }> {
  const loaded = await loadPdf(bytes);
  let pages: PlacedWord[][];
  try {
    pages = await eachPage(
      loaded.pdf,
      async (page) => {
        const read = await readPictureText(page);
        return read ? placeWords(page, read.lines) : [];
      },
      onProgress,
    );
  } finally {
    await loaded.destroy();
  }
  return {
    bytes: await writePictureText(bytes, pages),
    words: pages.reduce((sum, words) => sum + words.length, 0),
  };
}
