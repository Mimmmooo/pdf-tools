import { viewerCovered } from "../lib/viewerCovered";
import { useCallback, useEffect } from "react";
import type { Annotation } from "../lib/annotations";
import { logError } from "../lib/log";
import { runPdfOperation } from "../lib/pdfOperationsClient";
import { saveBytes } from "../lib/platform";
import { saveDocumentAs } from "../lib/saveDocument";
import { useDocumentStore } from "../store/documentStore";
import type { PdfDocumentEntry } from "../store/documentStore";
import { loadAnnotationFonts } from "../lib/systemFonts";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Editing, undo/redo and saving for one document, plus their keyboard shortcuts. */
export function useDocumentActions(doc: PdfDocumentEntry) {
  const applyEdit = useDocumentStore((state) => state.applyEdit);
  const setAnnotations = useDocumentStore((state) => state.setAnnotations);
  const undo = useDocumentStore((state) => state.undo);
  const redo = useDocumentStore((state) => state.redo);
  const setBusy = useDocumentStore((state) => state.setBusy);
  const setError = useDocumentStore((state) => state.setError);
  const busy = useDocumentStore((state) => state.busy);

  /** Run a background task with the busy indicator and error reporting. */
  const runTask = useCallback(
    async <T>(task: () => Promise<T>): Promise<T | undefined> => {
      setBusy(true);
      setError("");
      try {
        return await task();
      } catch (error) {
        logError("Task failed:", error);
        setError(errorMessage(error));
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [setBusy, setError],
  );

  /**
   * Replace the document with the result of `edit` (undoable). Annotations not yet written
   * into the PDF are written first, so page operations keep them on the right pages.
   */
  const edit = useCallback(
    async (editFn: (bytes: Uint8Array) => Promise<Uint8Array>) => {
      const { annotations } = doc;
      const result = await runTask(async () =>
        editFn(
          annotations.length > 0
            ? await runPdfOperation(
                "applyAnnotations",
                doc.bytes,
                annotations,
                await loadAnnotationFonts(annotations),
              )
            : doc.bytes,
        ),
      );
      if (result) applyEdit(doc.id, result);
      return result !== undefined;
    },
    [applyEdit, doc, runTask],
  );

  /** Write the pending annotations into the PDF (undoable). */
  const flattenAnnotations = useCallback(async () => {
    if (doc.annotations.length === 0) return true;
    return edit(async (bytes) => bytes);
  }, [doc.annotations.length, edit]);

  const updateAnnotations = useCallback(
    (update: (annotations: Annotation[]) => Annotation[]) => {
      const current = useDocumentStore.getState().documents.find((entry) => entry.id === doc.id);
      if (!current) return;
      setAnnotations(doc.id, update(current.annotations));
    },
    [doc.id, setAnnotations],
  );

  /** Save a PDF that is not the open document, such as extracted pages. */
  const exportBytes = useCallback(
    (bytes: Uint8Array, suggestedName: string) => runTask(() => saveBytes(bytes, suggestedName)),
    [runTask],
  );

  const saveAs = useCallback(() => saveDocumentAs(doc.id), [doc.id]);

  const canUndo = doc.history.length > 0;
  const canRedo = doc.future.length > 0;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (viewerCovered()) return;
      if (!(event.ctrlKey || event.metaKey) || busy) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea")) return;
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey && canUndo) {
        event.preventDefault();
        undo(doc.id);
      } else if (((key === "z" && event.shiftKey) || key === "y") && canRedo) {
        event.preventDefault();
        redo(doc.id);
      } else if (key === "s") {
        event.preventDefault();
        void saveAs();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, canRedo, canUndo, doc.id, redo, saveAs, undo]);

  return {
    busy,
    edit,
    flattenAnnotations,
    updateAnnotations,
    exportBytes,
    saveAs,
    canUndo,
    canRedo,
    undo: () => undo(doc.id),
    redo: () => redo(doc.id),
    runTask,
  };
}
