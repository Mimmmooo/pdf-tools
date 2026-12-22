import { create } from "zustand";
import type { Annotation } from "../lib/annotations";
import { describeChange } from "../lib/editHistory";
import type { EditStep } from "../lib/editHistory";
import type { OpenedFile } from "../lib/platform";

/** How many different versions of the PDF itself are kept for undo. */
export const UNDO_LIMIT = 20;
/** How many steps are kept. Most change annotations only, which takes little room. */
export const STEP_LIMIT = 300;

/** One undoable state of a document: its PDF bytes and the annotations not yet written in. */
export interface DocumentSnapshot {
  bytes: Uint8Array;
  annotations: Annotation[];
  /** What led to this state. */
  step: EditStep;
}

/**
 * `annotations` are drawn in Edit mode. They are shown over the pages and written into the PDF
 * when it is exported (or before a page operation).
 */
export interface PdfDocumentEntry extends DocumentSnapshot {
  /** Stays the same when the document is brought back the next time the app runs. */
  id: string;
  name: string;
  /** Path on disk when opened or exported on the desktop; null for browser uploads. */
  path: string | null;
  /** Earlier versions, most recent last. */
  history: DocumentSnapshot[];
  /** Versions undone, most recent last. */
  future: DocumentSnapshot[];
  /** The PDF with the annotations written in, as "Organize pages" shows it. */
  flattened?: Uint8Array;
  /** True when there are changes that have not been exported. */
  dirty: boolean;
  /** Brought back from an earlier time, and not changed since. */
  restored?: boolean;
  /** Of the exported file; before the first export it is that of the file opened. */
  fingerprint?: string;
}

interface DocumentState {
  documents: PdfDocumentEntry[];
  activeId: string | null;
  /** Goes up each time PDFs are opened, also when they were open already. */
  openings: number;
  error: string;
  busy: boolean;
  /** What a long task is doing now, shown until it is done; empty when nothing is. */
  status: string;
  /** `created`: made in the app, so they are in no file yet. */
  addDocuments: (files: OpenedFile[], created?: boolean) => void;
  /** Open documents kept from an earlier time, with their history. */
  restoreDocuments: (documents: PdfDocumentEntry[]) => void;
  closeDocument: (id: string) => void;
  setActive: (id: string) => void;
  setError: (message: string) => void;
  setBusy: (busy: boolean) => void;
  setStatus: (status: string) => void;
  /**
   * Replace a document's contents with an edited version (undoable), in which the caller has
   * written the pending annotations. `label` names the step in the history. `annotations` are
   * those it did not write, which stay pending.
   */
  applyEdit: (id: string, bytes: Uint8Array, label?: string, annotations?: Annotation[]) => void;
  /** Keep the PDF with its annotations written in, for showing it. The document stays the same. */
  flatten: (id: string, bytes: Uint8Array) => void;
  /** Replace the pending annotations (undoable). */
  setAnnotations: (id: string, annotations: Annotation[]) => void;
  undo: (id: string) => void;
  redo: (id: string) => void;
  /** Go to a step of the history, counted from the oldest. Later steps can be redone. */
  jumpTo: (id: string, index: number) => void;
  /**
   * Take a step out of the history, counted from the oldest. The other steps stay as they are;
   * taking out the step shown goes to the one before it (or after it, for the first).
   */
  removeStep: (id: string, index: number) => void;
  markSaved: (id: string, path: string | null, name: string, fingerprint?: string) => void;
}

const createId = () => `doc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

const snapshot = ({ bytes, annotations, step }: PdfDocumentEntry): DocumentSnapshot => ({
  bytes,
  annotations,
  step,
});

/** The history with one more state, without the oldest ones when it gets too large. */
function withSnapshot(doc: PdfDocumentEntry): DocumentSnapshot[] {
  const history = [...doc.history, snapshot(doc)].slice(-STEP_LIMIT);
  const versions = new Set<Uint8Array>();
  let first = history.length;
  while (first > 0) {
    versions.add(history[first - 1].bytes);
    if (versions.size > UNDO_LIMIT) break;
    first -= 1;
  }
  return history.slice(first);
}

/** What every change of a document's state has in common. */
const changed = { dirty: true, restored: false, flattened: undefined };

/** Move to a step of the history, counted from the oldest. */
function atStep(doc: PdfDocumentEntry, index: number): Partial<PdfDocumentEntry> | null {
  const states = [...doc.history, snapshot(doc), ...[...doc.future].reverse()];
  if (index === doc.history.length || !states[index]) return null;
  return {
    ...states[index],
    ...changed,
    history: states.slice(0, index),
    future: states.slice(index + 1).reverse(),
  };
}

/** The history without one of its steps. */
function withoutStep(doc: PdfDocumentEntry, index: number): Partial<PdfDocumentEntry> | null {
  const states = [...doc.history, snapshot(doc), ...[...doc.future].reverse()];
  const current = doc.history.length;
  if (states.length < 2 || !states[index]) return null;
  const kept = states.filter((_, other) => other !== index);
  if (index !== current) {
    const at = index < current ? current - 1 : current;
    return { history: kept.slice(0, at), future: kept.slice(at + 1).reverse() };
  }
  // The step shown is taken out: the one before it is shown, or for the first one, the next.
  const at = index > 0 ? index - 1 : 0;
  return {
    ...kept[at],
    ...changed,
    history: kept.slice(0, at),
    future: kept.slice(at + 1).reverse(),
  };
}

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
  openings: 0,
  error: "",
  busy: false,
  status: "",

  addDocuments: (files, created = false) =>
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
          annotations: [],
          step: { label: created ? "Created" : "Opened", at: Date.now() },
          history: [],
          future: [],
          dirty: created,
        };
        documents.push(entry);
        activeId = entry.id;
      }
      return { documents, activeId, openings: state.openings + 1, error: "" };
    }),

  restoreDocuments: (restored) =>
    set((state) => {
      const added = restored.filter((doc) => !state.documents.some(({ id }) => id === doc.id));
      const last = restored.at(-1);
      if (!last) return state;
      return {
        documents: [...state.documents, ...added],
        activeId: last.id,
        openings: state.openings + 1,
        error: "",
      };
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
  setStatus: (status) => set({ status }),

  applyEdit: (id, bytes, label = "Pages changed", annotations = []) =>
    set((state) => ({
      documents: updateDocument(state.documents, id, (doc) => ({
        ...changed,
        bytes,
        annotations,
        step: { label, at: Date.now() },
        history: withSnapshot(doc),
        future: [],
      })),
    })),

  flatten: (id, flattened) =>
    set((state) => ({ documents: updateDocument(state.documents, id, () => ({ flattened })) })),

  setAnnotations: (id, annotations) =>
    set((state) => ({
      documents: updateDocument(state.documents, id, (doc) =>
        doc.annotations === annotations
          ? null
          : {
              ...changed,
              annotations,
              step: { label: describeChange(doc.annotations, annotations), at: Date.now() },
              history: withSnapshot(doc),
              future: [],
            },
      ),
    })),

  undo: (id) =>
    set((state) => ({
      documents: updateDocument(state.documents, id, (doc) => atStep(doc, doc.history.length - 1)),
    })),

  redo: (id) =>
    set((state) => ({
      documents: updateDocument(state.documents, id, (doc) => atStep(doc, doc.history.length + 1)),
    })),

  jumpTo: (id, index) =>
    set((state) => ({
      documents: updateDocument(state.documents, id, (doc) => atStep(doc, index)),
    })),

  removeStep: (id, index) =>
    set((state) => ({
      documents: updateDocument(state.documents, id, (doc) => withoutStep(doc, index)),
    })),

  markSaved: (id, path, name, fingerprint) =>
    set((state) => ({
      documents: updateDocument(state.documents, id, () => ({
        path,
        name,
        dirty: false,
        restored: false,
        ...(fingerprint && { fingerprint }),
      })),
    })),
}));

export const selectActiveDocument = (state: DocumentState): PdfDocumentEntry | null =>
  state.documents.find((doc) => doc.id === state.activeId) ?? null;
