import { describe, expect, it } from "vitest";
import {
  deleteEdits,
  derivedFileName,
  isIdentity,
  moveEdits,
  rotateEdits,
} from "../src/lib/pageEdits";

const sources = (edits: { source: number }[]) => edits.map((edit) => edit.source);

describe("deleteEdits", () => {
  it("keeps every page that is not selected", () => {
    expect(sources(deleteEdits(5, [2, 4]))).toEqual([1, 3, 5]);
  });

  it("refuses to delete nothing or everything", () => {
    expect(() => deleteEdits(3, [])).toThrow("Select at least one page");
    expect(() => deleteEdits(2, [1, 2])).toThrow("at least one page");
  });
});

describe("rotateEdits", () => {
  it("rotates only the selected pages", () => {
    expect(rotateEdits(3, [2], 90).map((edit) => edit.rotation)).toEqual([0, 90, 0]);
  });

  it("requires a selection", () => {
    expect(() => rotateEdits(3, [], -90)).toThrow("Select at least one page");
  });
});

describe("moveEdits", () => {
  it("moves a page before another page", () => {
    expect(sources(moveEdits(5, [4], 2))).toEqual([1, 4, 2, 3, 5]);
  });

  it("moves a page to the end", () => {
    expect(sources(moveEdits(4, [1], null))).toEqual([2, 3, 4, 1]);
  });

  it("moves several pages as a block in their original order", () => {
    expect(sources(moveEdits(6, [5, 2], 1))).toEqual([2, 5, 1, 3, 4, 6]);
  });

  it("leaves pages in place when a block is dropped onto itself", () => {
    expect(sources(moveEdits(5, [2, 3], 3))).toEqual([1, 2, 3, 4, 5]);
    expect(sources(moveEdits(3, [3], 3))).toEqual([1, 2, 3]);
  });
});

describe("isIdentity", () => {
  it("detects edits that change nothing", () => {
    expect(isIdentity(moveEdits(3, [3], 1), 3)).toBe(false);
    expect(isIdentity(moveEdits(3, [2], 2), 3)).toBe(true);
    expect(isIdentity(rotateEdits(2, [1], 90), 2)).toBe(false);
  });
});

describe("derivedFileName", () => {
  it("adds a suffix before the extension", () => {
    expect(derivedFileName("report.PDF", "pages 1-3")).toBe("report (pages 1-3).pdf");
  });
});
