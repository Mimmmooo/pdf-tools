import { create } from "zustand";
import type { OpenedFile } from "../lib/platform";

export interface PdfDocumentEntry {
  id: string;
  name: string;
  /** Path on disk when opened on the desktop; null for browser uploads. */
  path: string | null;
  bytes: Uint8Array;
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
}

let nextId = 1;
const createId = () => `doc-${nextId++}`;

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
        const entry: PdfDocumentEntry = { id: createId(), ...file };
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
}));

export const selectActiveDocument = (state: DocumentState): PdfDocumentEntry | null =>
  state.documents.find((doc) => doc.id === state.activeId) ?? null;
