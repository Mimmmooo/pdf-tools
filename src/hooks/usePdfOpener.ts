import { useCallback, useEffect } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  getLaunchPdfPaths,
  isDesktop,
  pickPdfPaths,
  readBrowserFile,
  readPdfPath,
} from "../lib/platform";
import type { OpenedFile } from "../lib/platform";
import { getDropHandler } from "../lib/dropTarget";
import { isPdfPath } from "../lib/pdf/pdfFiles";
import { useDocumentStore } from "../store/documentStore";
import { usePreferencesStore } from "../store/preferencesStore";

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "Something went wrong while opening the file.";
}

/**
 * Loads PDFs into the document store from every supported source: the native
 * Open dialog, browser file inputs, desktop drag-and-drop, and launch arguments.
 */
export function usePdfOpener() {
  const addDocuments = useDocumentStore((state) => state.addDocuments);
  const setError = useDocumentStore((state) => state.setError);
  const setBusy = useDocumentStore((state) => state.setBusy);

  const load = useCallback(
    async (loaders: Array<() => Promise<OpenedFile>>) => {
      if (loaders.length === 0) return;
      setBusy(true);
      const opened: OpenedFile[] = [];
      const failures: string[] = [];
      for (const loader of loaders) {
        try {
          opened.push(await loader());
        } catch (error) {
          failures.push(errorMessage(error));
        }
      }
      addDocuments(opened);
      usePreferencesStore
        .getState()
        .addRecent(opened.flatMap((file) => (file.path ? [file.path] : [])));
      setError(failures.join(" "));
      setBusy(false);
    },
    [addDocuments, setBusy, setError],
  );

  const openPaths = useCallback(
    (paths: string[]) => {
      const pdfPaths = paths.filter(isPdfPath);
      if (pdfPaths.length < paths.length) {
        setError("Only PDF files can be opened.");
      }
      return load(pdfPaths.map((path) => () => readPdfPath(path)));
    },
    [load, setError],
  );

  /** Open a file from the recent list; one that was moved or deleted leaves the list. */
  const openRecent = useCallback(
    (path: string) =>
      load([
        async () => {
          try {
            return await readPdfPath(path);
          } catch (error) {
            usePreferencesStore.getState().removeRecent(path);
            throw error;
          }
        },
      ]),
    [load],
  );

  const openBrowserFiles = useCallback(
    (files: FileList | File[]) => load(Array.from(files, (file) => () => readBrowserFile(file))),
    [load],
  );

  const openFromDialog = useCallback(async () => {
    try {
      await openPaths(await pickPdfPaths());
    } catch (error) {
      setError(errorMessage(error));
    }
  }, [openPaths, setError]);

  // Desktop only: native drag-and-drop and files passed on the command line.
  useEffect(() => {
    if (!isDesktop()) return;

    let unlisten: (() => void) | undefined;
    let cancelled = false;

    void getLaunchPdfPaths()
      .then((paths) => {
        if (!cancelled) void openPaths(paths);
      })
      .catch((error: unknown) => setError(errorMessage(error)));

    void getCurrentWindow()
      .onDragDropEvent((event) => {
        if (event.payload.type !== "drop") return;
        const handler = getDropHandler();
        if (handler) handler(event.payload.paths);
        else void openPaths(event.payload.paths);
      })
      .then((stopListening) => {
        if (cancelled) stopListening();
        else unlisten = stopListening;
      });

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [openPaths, setError]);

  return { openFromDialog, openBrowserFiles, openRecent };
}
