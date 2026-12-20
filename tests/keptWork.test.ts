import { beforeEach, describe, expect, it } from "vitest";
import type { Annotation, InkAnnotation } from "../src/lib/annotations";
import { describeChange } from "../src/lib/editHistory";
import { fingerprint, unpackWork, WorkPacker } from "../src/lib/work/pack";
import type { KeptFont, Part } from "../src/lib/work/pack";
import { useDocumentStore } from "../src/store/documentStore";

const state = () => useDocumentStore.getState();
const picture = `data:image/png;base64,${"A".repeat(9000)}`;
const image = (box: [number, number, number, number]): Annotation => ({
  id: "i",
  page: 1,
  kind: "image",
  color: "#000000",
  src: picture,
  box,
});
const text = (words: string, changes = {}): Annotation => ({
  id: "t",
  page: 3,
  kind: "textEdit",
  color: "#000000",
  cover: [0, 0, 50, 12],
  x: 0,
  baseline: 3,
  fontSize: 12,
  font: "sans",
  fontFace: "PDF font x-1",
  savedCover: { background: "#ffffff", image: picture },
  text: words,
  ...changes,
});
const font: KeptFont = { face: "PDF font x-1", label: "Made up", bytes: new Uint8Array([7]) };
const fontOf = (face: string) => (face === font.face ? font : undefined);

describe("work kept on disk", () => {
  beforeEach(() => useDocumentStore.setState({ documents: [], activeId: null }));

  it("comes back with every step, and stores each thing once", () => {
    state().addDocuments([{ name: "a.pdf", path: "/a.pdf", bytes: new Uint8Array([1, 2]) }]);
    const id = state().activeId!;
    const packer = new WorkPacker();
    const stored = new Map<number, Part>();
    const keep = () => {
      const { work, added, removed } = packer.pack(state().documents[0], "print", true, fontOf);
      removed.forEach((key) => stored.delete(key));
      added.forEach((part, key) => stored.set(key, structuredClone(part)));
      return { work: structuredClone(work), added: added.size };
    };

    state().setAnnotations(id, [image([0, 0, 10, 10])]);
    // The PDF, the annotation and its picture.
    expect(keep().added).toBe(3);
    state().setAnnotations(id, [image([5, 5, 15, 15])]);
    expect(keep().added).toBe(1);
    state().setAnnotations(id, [...state().documents[0].annotations, text("New")]);
    expect(keep().added).toBe(2);
    state().applyEdit(id, new Uint8Array([3]), "Page 1 rotated");
    state().undo(id);
    const { work } = keep();

    const { doc, fonts } = unpackWork(work, stored);
    expect(doc).toEqual({ ...state().documents[0], fingerprint: "print", restored: true });
    expect(fonts).toEqual([font]);
    // Steps still share the PDF, so later changes store little.
    expect(doc.history[0].bytes).toBe(doc.bytes);

    // Steps that a new change replaced leave nothing behind.
    state().jumpTo(id, 0);
    state().setAnnotations(id, []);
    keep();
    expect([...stored.values()]).toEqual([new Uint8Array([1, 2])]);
  });

  it("does not open when a part is missing", () => {
    state().addDocuments([{ name: "a.pdf", path: null, bytes: new Uint8Array([1]) }], true);
    const { work } = new WorkPacker().pack(state().documents[0], "print", true, fontOf);
    expect(() => unpackWork(work, new Map())).toThrow("missing");
  });

  it("knows whether a file is still the same", () => {
    const bytes = Uint8Array.from({ length: 5000 }, (_, index) => index % 251);
    const other = bytes.slice();
    other[4000] ^= 1;
    expect(fingerprint(bytes)).toBe(fingerprint(bytes.slice()));
    expect(fingerprint(bytes)).not.toBe(fingerprint(other));
    expect(fingerprint(bytes)).not.toBe(fingerprint(bytes.subarray(1)));
  });
});

describe("names of steps", () => {
  const ink = (...strokes: number[][]): InkAnnotation => ({
    id: "d",
    page: 1,
    kind: "ink",
    color: "#ff0000",
    width: 2,
    strokes,
  });

  it("say what changed", () => {
    expect(describeChange([], [text("Hello")])).toBe("Text changed: “Hello” · page 3");
    expect(describeChange([text("a")], [text("b")])).toBe("Text changed: “b” · page 3");
    expect(describeChange([text("a")], [text("")])).toBe("Text removed · page 3");
    expect(describeChange([text("a")], [text("a", { color: "#ff0000" })])).toBe(
      "Text restyled · page 3",
    );
    expect(describeChange([], [ink([0, 0, 9, 9])])).toBe("Drawing added · page 1");
    expect(describeChange([ink([0, 0, 9, 9])], [ink([0, 0, 4, 4], [6, 6, 9, 9])])).toBe(
      "Drawing partly erased · page 1",
    );
    expect(describeChange([ink([0, 0, 9, 9])], [])).toBe("Drawing removed · page 1");
    expect(describeChange([image([0, 0, 9, 9])], [image([1, 1, 10, 10])])).toBe(
      "Picture moved · page 1",
    );
    expect(describeChange([image([0, 0, 9, 9])], [image([0, 0, 20, 20])])).toBe(
      "Picture resized · page 1",
    );
    expect(describeChange([image([0, 0, 9, 9]), text("a")], [])).toBe("2 items changed");
  });
});
