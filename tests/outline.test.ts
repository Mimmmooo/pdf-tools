import { describe, expect, it } from "vitest";
import {
  flattenOutline,
  loadOutline,
  resolveDestination,
  sectionOfPage,
  visibleEntry,
} from "../src/lib/outline";
import type { PDFDocumentProxy } from "../src/lib/pdfjs";

const ref = (num: number) => ({ num, gen: 0 });
const item = (title: string, dest: unknown, items: unknown[] = [], count?: number) => ({
  title,
  dest,
  items,
  count,
});

/** A ten-page PDF whose page N is object N + 100. */
function fakePdf(outline: unknown[] | null): PDFDocumentProxy {
  return {
    numPages: 10,
    getOutline: async () => outline,
    getDestination: async (name: string) =>
      name === "chapter2" ? [ref(105), { name: "FitH" }, 500] : null,
    getPageIndex: async ({ num }: { num: number }) => {
      if (num < 101 || num > 110) throw new Error("No such page.");
      return num - 101;
    },
  } as unknown as PDFDocumentProxy;
}

describe("resolveDestination", () => {
  const pdf = fakePdf(null);
  it("finds the page and the place on it", async () => {
    expect(await resolveDestination(pdf, [ref(103), { name: "XYZ" }, 72, 640, null])).toEqual({
      page: 3,
      point: [72, 640],
    });
    expect(await resolveDestination(pdf, "chapter2")).toEqual({ page: 5, point: [0, 500] });
    expect(await resolveDestination(pdf, [0, { name: "Fit" }])).toEqual({ page: 1, point: null });
    expect(await resolveDestination(pdf, [ref(102), { name: "FitR" }, 10, 20, 30, 40])).toEqual({
      page: 2,
      point: [10, 40],
    });
  });

  it("ignores places that do not exist", async () => {
    for (const destination of ["missing", null, undefined, [ref(999)], [10], [-1], []]) {
      expect(await resolveDestination(pdf, destination)).toBeNull();
    }
  });
});

describe("the contents list", () => {
  const outline = [
    item("One", [ref(101), { name: "Fit" }]),
    item(" Two\n ", "chapter2", [
      item("Two A", [ref(105), { name: "Fit" }]),
      item("Two B", [ref(107), { name: "Fit" }]),
    ]),
    item("", null, [], -2),
  ];

  it("keeps the tree and cleans the titles", async () => {
    const entries = await loadOutline(fakePdf(outline));
    expect(flattenOutline(entries).map(({ id, title }) => [id, title])).toEqual([
      ["0", "One"],
      ["1", "Two"],
      ["1.0", "Two A"],
      ["1.1", "Two B"],
      ["2", "Untitled"],
    ]);
    expect(entries[2]).toMatchObject({ target: null, folded: true });
    expect(await loadOutline(fakePdf(null))).toEqual([]);
  });

  it("knows the section of a page", async () => {
    const flat = flattenOutline(await loadOutline(fakePdf(outline)));
    expect([1, 4, 5, 6, 7, 10].map((page) => sectionOfPage(flat, page)?.title)).toEqual([
      "One",
      "One",
      "Two",
      "Two A",
      "Two B",
      "Two B",
    ]);
    expect(sectionOfPage(flat.slice(1), 2)).toBeNull();
  });

  it("points at the folded entry around a hidden one", () => {
    expect(visibleEntry("1.2.3", new Set())).toBe("1.2.3");
    expect(visibleEntry("1.2.3", new Set(["1.2"]))).toBe("1.2");
    expect(visibleEntry("1.2.3", new Set(["1", "1.2"]))).toBe("1");
    expect(visibleEntry("1.2.3", new Set(["1.2.3"]))).toBe("1.2.3");
  });
});
