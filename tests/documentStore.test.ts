import { beforeEach, describe, expect, it } from "vitest";
import {
  selectActiveDocument,
  STEP_LIMIT,
  UNDO_LIMIT,
  useDocumentStore,
} from "../src/store/documentStore";

const file = (name: string, path: string | null = null) => ({
  name,
  path,
  bytes: new TextEncoder().encode("%PDF-1.7"),
});

const state = () => useDocumentStore.getState();

describe("document store", () => {
  beforeEach(() => {
    useDocumentStore.setState({ documents: [], activeId: null, error: "", busy: false });
  });

  it("opens documents and activates the last one", () => {
    state().addDocuments([file("a.pdf"), file("b.pdf")]);
    expect(state().documents.map((doc) => doc.name)).toEqual(["a.pdf", "b.pdf"]);
    expect(selectActiveDocument(state())?.name).toBe("b.pdf");
  });

  it("switches to an already open file instead of opening it twice", () => {
    state().addDocuments([file("a.pdf", "/docs/a.pdf"), file("b.pdf", "/docs/b.pdf")]);
    state().addDocuments([file("a.pdf", "/docs/a.pdf")]);
    expect(state().documents).toHaveLength(2);
    expect(selectActiveDocument(state())?.path).toBe("/docs/a.pdf");
  });

  it("clears a previous error when files open", () => {
    state().setError("Only PDF files can be opened.");
    state().addDocuments([file("a.pdf")]);
    expect(state().error).toBe("");
  });

  it("activates a neighbour when the active document closes", () => {
    state().addDocuments([file("a.pdf"), file("b.pdf"), file("c.pdf")]);
    const [first, second] = state().documents;
    state().setActive(second.id);
    state().closeDocument(second.id);
    expect(selectActiveDocument(state())?.name).toBe("c.pdf");
    state().closeDocument(state().activeId!);
    expect(selectActiveDocument(state())?.id).toBe(first.id);
    state().closeDocument(first.id);
    expect(state().activeId).toBeNull();
  });

  it("ignores unknown ids", () => {
    state().addDocuments([file("a.pdf")]);
    state().closeDocument("missing");
    expect(state().documents).toHaveLength(1);
  });

  it("applies edits with undo and redo", () => {
    state().addDocuments([file("a.pdf", "/docs/a.pdf")]);
    const id = state().activeId!;
    const original = state().documents[0].bytes;
    const edited = new Uint8Array([1, 2, 3]);

    state().applyEdit(id, edited);
    expect(state().documents[0].bytes).toBe(edited);
    expect(state().documents[0].dirty).toBe(true);

    state().undo(id);
    expect(state().documents[0].bytes).toBe(original);
    state().redo(id);
    expect(state().documents[0].bytes).toBe(edited);

    // Undo with no history and redo with no future change nothing.
    state().redo(id);
    expect(state().documents[0].bytes).toBe(edited);
  });

  it("drops the redo list after a new edit and caps the undo history", () => {
    state().addDocuments([file("a.pdf")]);
    const id = state().activeId!;
    state().applyEdit(id, new Uint8Array([1]));
    state().undo(id);
    state().applyEdit(id, new Uint8Array([2]));
    expect(state().documents[0].future).toHaveLength(0);

    for (let index = 0; index < UNDO_LIMIT + 5; index += 1) {
      state().applyEdit(id, new Uint8Array([index]));
    }
    expect(state().documents[0].history).toHaveLength(UNDO_LIMIT);
  });

  it("undoes and redoes annotation changes without touching the PDF bytes", () => {
    state().addDocuments([file("a.pdf")]);
    const id = state().activeId!;
    const original = state().documents[0].bytes;
    const note = {
      id: "n1",
      page: 1,
      kind: "note" as const,
      color: "#ffd400",
      x: 10,
      y: 50,
      text: "Hi",
    };

    state().setAnnotations(id, [note]);
    expect(state().documents[0].annotations).toEqual([note]);
    expect(state().documents[0].bytes).toBe(original);
    expect(state().documents[0].dirty).toBe(true);

    state().undo(id);
    expect(state().documents[0].annotations).toEqual([]);
    state().redo(id);
    expect(state().documents[0].annotations).toEqual([note]);

    // Writing annotations into the PDF clears them; undo brings them back with the old bytes.
    const baked = new Uint8Array([9]);
    state().applyEdit(id, baked);
    expect(state().documents[0].annotations).toEqual([]);
    state().undo(id);
    expect(state().documents[0].bytes).toBe(original);
    expect(state().documents[0].annotations).toEqual([note]);
  });

  it("marks a document saved under its new name", () => {
    state().addDocuments([file("a.pdf")]);
    const id = state().activeId!;
    state().applyEdit(id, new Uint8Array([1]));
    state().markSaved(id, "/docs/b.pdf", "b.pdf");
    expect(state().documents[0]).toMatchObject({
      name: "b.pdf",
      path: "/docs/b.pdf",
      dirty: false,
    });
  });

  it("keeps the document as it is while a flattened copy is shown", () => {
    state().addDocuments([file("a.pdf", "/docs/a.pdf")]);
    const id = state().activeId!;
    const note = { id: "n", page: 1, kind: "note", color: "#fff", x: 0, y: 0, text: "x" } as const;
    state().setAnnotations(id, [note]);
    state().markSaved(id, "/docs/a.pdf", "a.pdf");
    const before = state().documents[0];

    const flattened = new Uint8Array([1]);
    state().flatten(id, flattened);
    expect(state().documents[0]).toEqual({ ...before, flattened });
    // The copy is no longer right after a change.
    state().setAnnotations(id, []);
    expect(state().documents[0].flattened).toBeUndefined();
  });

  it("names its steps and jumps to any of them", () => {
    state().addDocuments([file("a.pdf")]);
    const id = state().activeId!;
    const note = { id: "n", page: 2, kind: "note", color: "#fff", x: 0, y: 0, text: "Hi" } as const;
    state().setAnnotations(id, [note]);
    state().applyEdit(id, new Uint8Array([1]), "Page 1 rotated");
    state().setAnnotations(id, [{ ...note, id: "m", text: "Last" }]);
    const labels = () => {
      const { history, step, future } = state().documents[0];
      return [
        ...history.map((item) => item.step),
        step,
        ...[...future].reverse().map((item) => item.step),
      ].map((item) => item.label);
    };
    const all = [
      "Opened",
      "Note added: “Hi” · page 2",
      "Page 1 rotated",
      "Note added: “Last” · page 2",
    ];
    expect(labels()).toEqual(all);

    state().jumpTo(id, 1);
    expect(state().documents[0].annotations).toEqual([note]);
    expect(labels()).toEqual(all);
    state().jumpTo(id, 3);
    expect(state().documents[0].annotations[0]).toMatchObject({ text: "Last" });
    state().jumpTo(id, 0);
    expect(state().documents[0]).toMatchObject({ annotations: [], history: [] });
    state().jumpTo(id, 9);
    expect(labels()).toEqual(all);
    state().setAnnotations(id, [note]);
    expect(labels()).toEqual(all.slice(0, 2));
  });

  it("keeps many small steps, but few versions of the PDF", () => {
    state().addDocuments([file("a.pdf")]);
    const id = state().activeId!;
    for (let index = 0; index < UNDO_LIMIT * 3; index += 1) state().setAnnotations(id, []);
    expect(state().documents[0].history).toHaveLength(UNDO_LIMIT * 3);
    for (let index = 0; index < STEP_LIMIT; index += 1) state().setAnnotations(id, []);
    expect(state().documents[0].history).toHaveLength(STEP_LIMIT);
  });

  it("counts PDFs made in the app as not exported", () => {
    state().addDocuments([file("Untitled.pdf")], true);
    expect(state().documents[0]).toMatchObject({ dirty: true, step: { label: "Created" } });
  });
});
