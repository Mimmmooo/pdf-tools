import { fileNameFromPath } from "./pdf/pdfFiles";
import { useDocumentStore } from "../store/documentStore";
import { logError } from "./log";
import { finishTyping } from "./pendingTyping";
import { runPdfOperation } from "./pdfOperationsClient";
import { saveBytes } from "./platform";
import { loadAnnotationFonts } from "./systemFonts";
import { fingerprint } from "./work/pack";
import { makeSearchable } from "./ocr/searchablePdf";
import { usePreferencesStore } from "../store/preferencesStore";

const IMAGE = new TextEncoder().encode("/Image");
const SUBTYPE = new TextEncoder().encode("/Subtype");
const SPACE = new Set([0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20]);
const isNameLetter = (byte: number) =>
  (byte >= 0x30 && byte <= 0x39) ||
  (byte >= 0x41 && byte <= 0x5a) ||
  (byte >= 0x61 && byte <= 0x7a);
const isAt = (bytes: Uint8Array, word: Uint8Array, at: number) =>
  at >= 0 && word.every((byte, index) => bytes[at + index] === byte);

/**
 * Whether the PDF has a picture. Pictures are streams, and streams are never packed into other
 * objects, so "/Subtype /Image" is always in the file as it is.
 */
export function hasPictures(bytes: Uint8Array): boolean {
  for (let at = bytes.indexOf(0x2f); at >= 0; at = bytes.indexOf(0x2f, at + 1)) {
    // "/I" first: most names are left at once.
    if (bytes[at + 1] !== 0x49 || !isAt(bytes, IMAGE, at)) continue;
    // "/ImageB" and the like are other names.
    if (isNameLetter(bytes[at + IMAGE.length])) continue;
    let end = at;
    while (end > 0 && SPACE.has(bytes[end - 1])) end -= 1;
    if (isAt(bytes, SUBTYPE, end - SUBTYPE.length)) return true;
  }
  return false;
}

/**
 * The PDF with the text read from its pictures and scans written into it, invisibly, so it can be
 * selected and searched in every PDF program. Pages read before are ready at once. When reading
 * fails, the PDF is written as it is: the pictures are what matters.
 */
async function withPictureText(bytes: Uint8Array): Promise<Uint8Array> {
  if (!usePreferencesStore.getState().preferences.readPictures || !hasPictures(bytes)) return bytes;
  const store = useDocumentStore.getState();
  try {
    const result = await makeSearchable(bytes, (done, total) =>
      store.setStatus(`Writing the text of the pictures into the PDF: page ${done} of ${total}…`),
    );
    return result.bytes;
  } catch (error) {
    logError("Writing the text of the pictures failed:", error);
    return bytes;
  } finally {
    store.setStatus("");
  }
}

/**
 * Ask where to write one open document as a PDF file. Returns true when it was written, false
 * when the user cancelled or it failed (the error is shown in the app).
 */
export async function exportDocument(id: string): Promise<boolean> {
  finishTyping();
  const store = useDocumentStore.getState();
  const doc = store.documents.find((entry) => entry.id === id);
  if (!doc) return false;

  store.setBusy(true);
  store.setError("");
  try {
    // Annotations drawn in Edit mode stay editable in the app and are written into the copy
    // that is exported.
    const marked =
      doc.annotations.length > 0
        ? await runPdfOperation(
            "applyAnnotations",
            doc.bytes,
            doc.annotations,
            await loadAnnotationFonts(doc.annotations),
          )
        : doc.bytes;
    const bytes = await withPictureText(marked);
    const savedPath = await saveBytes(bytes, doc.name);
    if (!savedPath) return false;
    const isPath = /[\\/]/.test(savedPath);
    store.markSaved(
      doc.id,
      isPath ? savedPath : doc.path,
      fileNameFromPath(savedPath),
      fingerprint(bytes),
    );
    return true;
  } catch (error) {
    logError(`Exporting ${doc.name} failed:`, error);
    store.setError(error instanceof Error ? error.message : String(error));
    return false;
  } finally {
    useDocumentStore.getState().setBusy(false);
  }
}
