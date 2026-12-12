import { create } from "zustand";
import type { OpenedFile } from "../lib/platform";

/** How many earlier versions of a document are kept for undo. */
export const UNDO_LIMIT = 20;

export interface PdfDocumentEntry {
  id: string;
  name: string;
  /** Path on disk when opened or saved on the desktop; null for browser uploads. */
  path: string | null;
  bytes: Uint8Array;
  /** Earlier versions, most recent last. */
  history: Uint8Array[];
  /** Versions undone, most recent last. */
  future: Uint8Array[];
  /** True when there are changes that have not been saved. */
  dirty: boolean;
}

interface DocumentState {
  documents: PdfDocumentEntry[];
  activeId: string | null;
  error: string;
  busy: boolean;
  addDocuments: (files: OpenedFile[]) => void;
  closeDocument: (id: string) => void;
  setActive: (id: string) => void;
  setError: (message: string) => void;
  setBusy: (busy: boolean) => void;
  /** Replace a document's contents with an edited version (undoable). */
  applyEdit: (id: string, bytes: Uint8Array) => void;
  undo: (id: string) => void;
  redo: (id: string) => void;
  markSaved: (id: string, path: string | null, name: string) => void;
}

let nextId = 1;
const createId = () => `doc-${nextId++}`;

function updateDocument(
  documents: PdfDocumentEntry[],
  id: string,
  update: (doc: PdfDocumentEntry) => Partial<PdfDocumentEntry> | null,
): PdfDocumentEntry[] {
  return documents.map((doc) => {
    if (doc.id !== id) return doc;
    const changes = update(doc);
    return changes ? { ...doc, ...changes } : doc;
  });
}

export const useDocumentStore = create<DocumentState>()((set) => ({
  documents: [],
  activeId: null,
  error: "",
  busy: false,

  addDocuments: (files) =>
    set((state) => {
      if (files.length === 0) return state;

      const documents = [...state.documents];
      let activeId = state.activeId;
      for (const file of files) {
        // Re-opening a file that is already open just switches to it.
        const existing = file.path ? documents.find((doc) => doc.path === file.path) : undefined;
        if (existing) {
          activeId = existing.id;
          continue;
        }
        const entry: PdfDocumentEntry = {
          id: createId(),
          ...file,
          history: [],
          future: [],
          dirty: false,
        };
        documents.push(entry);
        activeId = entry.id;
      }
      return { documents, activeId, error: "" };
    }),

  closeDocument: (id) =>
    set((state) => {
      const index = state.documents.findIndex((doc) => doc.id === id);
      if (index === -1) return state;

      const documents = state.documents.filter((doc) => doc.id !== id);
      let activeId = state.activeId;
      if (activeId === id) {
        activeId = documents[Math.min(index, documents.length - 1)]?.id ?? null;
      }
      return { documents, activeId };
    }),

  setActive: (id) => set({ activeId: id }),
  setError: (error) => set({ error }),
  setBusy: (busy) => set({ busy }),

  applyEdit: (id, bytes) =>
    set((state) => ({
      documents: updateDocument(state.documents, id, (doc) => ({
        bytes,
        history: [...doc.history, doc.bytes].slice(-UNDO_LIMIT),
        future: [],
        dirty: true,
      })),
    })),

  undo: (id) =>
    set((state) => ({
      documents: updateDocument(state.documents, id, (doc) => {
        const previous = doc.history.at(-1);
        if (!previous) return null;
        return {
          bytes: previous,
          history: doc.history.slice(0, -1),
          future: [...doc.future, doc.bytes],
          dirty: true,
        };
      }),
    })),

  redo: (id) =>
    set((state) => ({
      documents: updateDocument(state.documents, id, (doc) => {
        const next = doc.future.at(-1);
        if (!next) return null;
        return {
          bytes: next,
          history: [...doc.history, doc.bytes].slice(-UNDO_LIMIT),
          future: doc.future.slice(0, -1),
          dirty: true,
        };
      }),
    })),

  markSaved: (id, path, name) =>
    set((state) => ({
      documents: updateDocument(state.documents, id, () => ({ path, name, dirty: false })),
    })),
}));

export const selectActiveDocument = (state: DocumentState): PdfDocumentEntry | null =>
  state.documents.find((doc) => doc.id === state.activeId) ?? null;
