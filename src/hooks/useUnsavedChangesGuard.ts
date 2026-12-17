import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { UnsavedChangesPrompt } from "../components/UnsavedChangesDialog";
import { logError } from "../lib/log";
import { isDesktop } from "../lib/platform";
import { saveDocumentAs } from "../lib/saveDocument";
import { useDocumentStore } from "../store/documentStore";
import { installsOnQuit, useUpdateStore } from "../store/updateStore";

interface PendingClose {
  prompt: UnsavedChangesPrompt;
  ids: string[];
  /** Runs once the documents are saved or the user chose not to save. */
  proceed: () => void;
}

const dirtyDocuments = () => useDocumentStore.getState().documents.filter((doc) => doc.dirty);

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
 * Asks "Save changes?" before a tab with unsaved changes closes, and before the app quits
 * (window close button, Cmd+Q, Alt+F4) while any document has unsaved changes.
 */
export function useUnsavedChangesGuard() {
  const [pending, setPending] = useState<PendingClose | null>(null);
  const [saving, setSaving] = useState(false);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;

  const closeDocument = useDocumentStore((state) => state.closeDocument);

  /** Close a tab, asking first when it has unsaved changes. */
  const requestCloseDocument = useCallback(
    (id: string) => {
      const doc = useDocumentStore.getState().documents.find((entry) => entry.id === id);
      if (!doc) return;
      if (!doc.dirty) {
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

  /** Run something that ends the app, asking first when documents have unsaved changes. */
  const requestQuit = useCallback((proceed: () => void) => {
    if (pendingRef.current?.prompt.kind === "quit") return;
    const dirty = dirtyDocuments();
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
        if (dirtyDocuments().length === 0) return;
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
        if (dirtyDocuments().length === 0 && !installsOnQuit() && !installing) return;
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

  const discard = useCallback(() => {
    const current = pendingRef.current;
    setPending(null);
    current?.proceed();
  }, []);

  /** Save each document in turn; stop (and stay open) if any save is cancelled or fails. */
  const save = useCallback(async () => {
    const current = pendingRef.current;
    if (!current) return;
    setSaving(true);
    try {
      for (const id of current.ids) {
        const stillDirty = useDocumentStore
          .getState()
          .documents.some((doc) => doc.id === id && doc.dirty);
        if (stillDirty && !(await saveDocumentAs(id))) {
          setPending(null);
          return;
        }
      }
      setPending(null);
      current.proceed();
    } finally {
      setSaving(false);
    }
  }, []);

  return {
    prompt: pending?.prompt ?? null,
    saving,
    requestCloseDocument,
    requestQuit,
    save: () => void save(),
    discard,
    cancel,
  };
}
