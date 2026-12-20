import { fileNameFromPath } from "./pdf/pdfFiles";
import { useDocumentStore } from "../store/documentStore";
import { logError } from "./log";
import { finishTyping } from "./pendingTyping";
import { runPdfOperation } from "./pdfOperationsClient";
import { saveBytes } from "./platform";
import { loadAnnotationFonts } from "./systemFonts";
import { fingerprint } from "./work/pack";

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
    const bytes =
      doc.annotations.length > 0
        ? await runPdfOperation(
            "applyAnnotations",
            doc.bytes,
            doc.annotations,
            await loadAnnotationFonts(doc.annotations),
          )
        : doc.bytes;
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
