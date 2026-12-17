import { beforeEach, describe, expect, it } from "vitest";
import { selectActiveDocument, UNDO_LIMIT, useDocumentStore } from "../src/store/documentStore";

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
});
