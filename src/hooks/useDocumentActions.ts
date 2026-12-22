import { viewerCovered } from "../lib/viewerCovered";
import { useCallback, useEffect } from "react";
import type { Annotation } from "../lib/annotations";
import { logError } from "../lib/log";
import { runPdfOperation } from "../lib/pdfOperationsClient";
import { saveBytes } from "../lib/platform";
import { exportDocument } from "../lib/exportDocument";
import { useDocumentStore } from "../store/documentStore";
import type { PdfDocumentEntry } from "../store/documentStore";
import { loadAnnotationFonts } from "../lib/systemFonts";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The PDF with its pending annotations written in. */
const writtenBytes = async ({ bytes, annotations, flattened }: PdfDocumentEntry) =>
  annotations.length > 0 && !flattened
    ? runPdfOperation(
        "applyAnnotations",
        bytes,
        annotations,
        await loadAnnotationFonts(annotations),
      )
    : (flattened ?? bytes);

/** Editing, undo/redo and saving for one document, plus their keyboard shortcuts. */
export function useDocumentActions(doc: PdfDocumentEntry) {
  const applyEdit = useDocumentStore((state) => state.applyEdit);
  const flatten = useDocumentStore((state) => state.flatten);
  const setAnnotations = useDocumentStore((state) => state.setAnnotations);
  const undo = useDocumentStore((state) => state.undo);
  const redo = useDocumentStore((state) => state.redo);
  const jumpTo = useDocumentStore((state) => state.jumpTo);
  const removeStep = useDocumentStore((state) => state.removeStep);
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
    async (label: string, editFn: (bytes: Uint8Array) => Promise<Uint8Array>) => {
      const result = await runTask(async () => editFn(await writtenBytes(doc)));
      if (result) applyEdit(doc.id, result, label);
      return result !== undefined;
    },
    [applyEdit, doc, runTask],
  );

  /** Write the pending annotations into a copy of the PDF, for "Organize pages" to show. */
  const flattenAnnotations = useCallback(async () => {
    // Typing that a click has just finished is not in `doc` yet.
    const current = useDocumentStore.getState().documents.find((entry) => entry.id === doc.id);
    if (!current || current.flattened || current.annotations.length === 0) return true;
    const result = await runTask(() => writtenBytes(current));
    if (result) flatten(doc.id, result);
    return result !== undefined;
  }, [doc.id, flatten, runTask]);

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

  const exportPdf = useCallback(() => exportDocument(doc.id), [doc.id]);

  const canUndo = doc.history.length > 0;
  const canRedo = doc.future.length > 0;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (viewerCovered()) return;
      if (!(event.ctrlKey || event.metaKey) || busy) return;
      const target = event.target as HTMLElement | null;
      const key = event.key.toLowerCase();
      // Exporting also works while typing on a page; that text is exported too.
      const exporting = key === "s" && target?.closest(".annotation-layer");
      if (target?.closest("input, textarea") && !exporting) return;
      if (key === "z" && !event.shiftKey && canUndo) {
        event.preventDefault();
        undo(doc.id);
      } else if (((key === "z" && event.shiftKey) || key === "y") && canRedo) {
        event.preventDefault();
        redo(doc.id);
      } else if (key === "s") {
        event.preventDefault();
        void exportPdf();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, canRedo, canUndo, doc.id, redo, exportPdf, undo]);

  return {
    busy,
    edit,
    flattenAnnotations,
    updateAnnotations,
    exportBytes,
    exportPdf,
    canUndo,
    canRedo,
    undo: () => undo(doc.id),
    redo: () => redo(doc.id),
    jumpTo: (index: number) => jumpTo(doc.id, index),
    removeStep: (index: number) => removeStep(doc.id, index),
    runTask,
  };
}
