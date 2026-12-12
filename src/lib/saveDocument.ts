import { fileNameFromPath } from "../pdfFiles";
import { useDocumentStore } from "../store/documentStore";
import { logError } from "./log";
import { saveBytes } from "./platform";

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
    const savedPath = await saveBytes(doc.bytes, doc.name);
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
