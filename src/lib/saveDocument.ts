import { fileNameFromPath } from "./pdf/pdfFiles";
import { useDocumentStore } from "../store/documentStore";
import { logError } from "./log";
import { runPdfOperation } from "./pdfOperationsClient";
import { saveBytes } from "./platform";
import { loadAnnotationFonts } from "./systemFonts";

/**
 * Show the Save dialog for one open document and write it. Returns true when the document was
 * saved, false when the user cancelled or saving failed (the error is shown in the app).
 */
export async function saveDocumentAs(id: string): Promise<boolean> {
  const store = useDocumentStore.getState();
  const doc = store.documents.find((entry) => entry.id === id);
  if (!doc) return false;

  store.setBusy(true);
  store.setError("");
  try {
    // Annotations drawn in Edit mode stay editable in the app and are written into the copy
    // that is saved.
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
    store.markSaved(doc.id, isPath ? savedPath : doc.path, fileNameFromPath(savedPath));
    return true;
  } catch (error) {
    logError(`Saving ${doc.name} failed:`, error);
    store.setError(error instanceof Error ? error.message : String(error));
    return false;
  } finally {
    useDocumentStore.getState().setBusy(false);
  }
}
