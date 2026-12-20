import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { UnsavedChangesPrompt } from "../components/UnsavedChangesDialog";
import { logError } from "../lib/log";
import { isDesktop } from "../lib/platform";
import { finishTyping } from "../lib/pendingTyping";
import { exportDocument } from "../lib/exportDocument";
import { discardOnClose, finishKeeping, isKeeping } from "../lib/work/keeper";
import { useDocumentStore } from "../store/documentStore";
import type { PdfDocumentEntry } from "../store/documentStore";
import { installsOnQuit, useUpdateStore } from "../store/updateStore";
import { useWorkStore } from "../store/workStore";

interface PendingClose {
  prompt: UnsavedChangesPrompt;
  ids: string[];
  /** Runs once the user has chosen what to do with the changes. */
  proceed: () => void;
}

/**
 * Whether to mention that a document's changes are not exported. Not again for changes that were
 * only brought back, unless they could not be kept.
 */
const needsReminder = (doc: PdfDocumentEntry) =>
  doc.dirty && (!doc.restored || useWorkStore.getState().failed.includes(doc.id));

/** Documents to ask about, counting text that is still being typed. */
const unexportedDocuments = () => {
  finishTyping();
  return useDocumentStore.getState().documents.filter(needsReminder);
};

/** Close the app. `installUpdate` is false when it is about to be uninstalled. */
export async function quitApp(installUpdate = true): Promise<void> {
  // "Install automatically": put a downloaded update in place first. A failure is logged and
  // never keeps the app from quitting.
  if (installUpdate && installsOnQuit()) await useUpdateStore.getState().install(false);
  // destroy() skips the close-requested event, so this does not ask again.
  await getCurrentWindow()
    .destroy()
    .catch((error: unknown) => logError("Could not close the window:", error));
}

/**
 * Before a tab closes or the app quits (window close button, Cmd+Q, Alt+F4), says that changes
 * are not in a PDF file yet. They are kept on this computer, unless the user discards them.
 */
export function useUnsavedChangesGuard() {
  const [pending, setPending] = useState<PendingClose | null>(null);
  const [exporting, setExporting] = useState(false);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;

  const closeDocument = useDocumentStore((state) => state.closeDocument);

  /** Close a tab, asking first when it has changes that are not exported. */
  const requestCloseDocument = useCallback(
    (id: string) => {
      finishTyping();
      const doc = useDocumentStore.getState().documents.find((entry) => entry.id === id);
      if (!doc) return;
      if (!needsReminder(doc)) {
        closeDocument(id);
        return;
      }
      setPending({
        prompt: { kind: "close", names: [doc.name] },
        ids: [id],
        proceed: () => closeDocument(id),
      });
    },
    [closeDocument],
  );

  /** Run something that ends the app, asking first when changes are not exported. */
  const requestQuit = useCallback((end: () => void) => {
    // Nothing may be left half written.
    const proceed = () => void finishKeeping().then(end);
    if (pendingRef.current?.prompt.kind === "quit") return;
    const dirty = unexportedDocuments();
    if (dirty.length === 0) {
      proceed();
      return;
    }
    setPending({
      prompt: { kind: "quit", names: dirty.map((doc) => doc.name) },
      ids: dirty.map((doc) => doc.id),
      proceed,
    });
  }, []);

  // Desktop: intercept closing the window. Browser: the standard "leave site?" warning.
  useEffect(() => {
    if (!isDesktop()) {
      const onBeforeUnload = (event: BeforeUnloadEvent) => {
        if (unexportedDocuments().length === 0) return;
        // Changes that are kept come back the next time.
        if (!isKeeping() && useWorkStore.getState().failed.length === 0) return;
        event.preventDefault();
        event.returnValue = "";
      };
      window.addEventListener("beforeunload", onBeforeUnload);
      return () => window.removeEventListener("beforeunload", onBeforeUnload);
    }

    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void getCurrentWindow()
      .onCloseRequested((event) => {
        const installing = useUpdateStore.getState().status === "installing";
        if (
          unexportedDocuments().length === 0 &&
          !isKeeping() &&
          !installsOnQuit() &&
          !installing
        ) {
          return;
        }
        event.preventDefault();
        // The app closes or restarts by itself once the installation is done.
        if (!installing) requestQuit(() => void quitApp());
      })
      .then((stop) => {
        if (cancelled) stop();
        else unlisten = stop;
      })
      .catch((error: unknown) => logError("Could not watch for window close:", error));

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [requestQuit]);

  const cancel = useCallback(() => setPending(null), []);

  /** Go on without exporting. The changes are kept. */
  const keep = useCallback(() => {
    const current = pendingRef.current;
    setPending(null);
    current?.proceed();
  }, []);

  /** Go on, and delete the changes. */
  const discard = useCallback(() => {
    const current = pendingRef.current;
    if (!current) return;
    for (const id of current.ids) {
      discardOnClose(id);
      closeDocument(id);
    }
    keep();
  }, [closeDocument, keep]);

  /** Export each document in turn; stop (and stay open) if any is cancelled or fails. */
  const exportAll = useCallback(async () => {
    const current = pendingRef.current;
    if (!current) return;
    setExporting(true);
    try {
      for (const id of current.ids) {
        const stillDirty = useDocumentStore
          .getState()
          .documents.some((doc) => doc.id === id && doc.dirty);
        if (stillDirty && !(await exportDocument(id))) {
          setPending(null);
          return;
        }
      }
      setPending(null);
      current.proceed();
    } finally {
      setExporting(false);
    }
  }, []);

  const kept = useWorkStore((state) => !pending?.ids.some((id) => state.failed.includes(id)));

  return {
    prompt: pending?.prompt ?? null,
    /** The changes are safe on this computer. */
    kept,
    exporting,
    requestCloseDocument,
    requestQuit,
    exportAll: () => void exportAll(),
    keep,
    discard,
    cancel,
  };
}
