import { useCallback, useEffect } from "react";
import { logError } from "../lib/log";
import { saveBytes } from "../lib/platform";
import { fileNameFromPath } from "../pdfFiles";
import { useDocumentStore } from "../store/documentStore";
import type { PdfDocumentEntry } from "../store/documentStore";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Editing, undo/redo and saving for one document, plus their keyboard shortcuts. */
export function useDocumentActions(doc: PdfDocumentEntry) {
  const applyEdit = useDocumentStore((state) => state.applyEdit);
  const undo = useDocumentStore((state) => state.undo);
  const redo = useDocumentStore((state) => state.redo);
  const markSaved = useDocumentStore((state) => state.markSaved);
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

  /** Replace the document with the result of `edit` (undoable). */
  const edit = useCallback(
    async (editFn: (bytes: Uint8Array) => Promise<Uint8Array>) => {
      const result = await runTask(() => editFn(doc.bytes));
      if (result) applyEdit(doc.id, result);
      return result !== undefined;
    },
    [applyEdit, doc.bytes, doc.id, runTask],
  );

  /** Save a PDF that is not the open document, such as extracted pages. */
  const exportBytes = useCallback(
    (bytes: Uint8Array, suggestedName: string) => runTask(() => saveBytes(bytes, suggestedName)),
    [runTask],
  );

  const saveAs = useCallback(async () => {
    const savedPath = await runTask(() => saveBytes(doc.bytes, doc.name));
    if (!savedPath) return;
    const isPath = /[\\/]/.test(savedPath);
    markSaved(doc.id, isPath ? savedPath : doc.path, fileNameFromPath(savedPath));
  }, [doc.bytes, doc.id, doc.name, doc.path, markSaved, runTask]);

  const canUndo = doc.history.length > 0;
  const canRedo = doc.future.length > 0;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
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
    exportBytes,
    saveAs,
    canUndo,
    canRedo,
    undo: () => undo(doc.id),
    redo: () => redo(doc.id),
    runTask,
  };
}
