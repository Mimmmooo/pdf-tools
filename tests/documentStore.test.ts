import { beforeEach, describe, expect, it } from "vitest";
import { selectActiveDocument, useDocumentStore } from "../src/store/documentStore";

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
});
