import { describe, expect, it } from "vitest";
import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFPageLeaf, PDFString } from "pdf-lib";
import type { PDFObject, PDFRef } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { loadOutline, resolveDestination } from "../src/lib/outline";
import type { OutlineEntry } from "../src/lib/outline";
import type { PDFDocumentProxy } from "../src/lib/pdfjs";
import { insertBlankPages } from "../src/lib/pdf/pdfCreate";
import {
  appendPdfs,
  extractPages,
  rearrangePages,
  splitByRanges,
} from "../src/lib/pdf/pdfOperations";

/** A destination: a one-based page, a name, or the raw object. */
type Goal = number | string | PDFObject;
interface Line {
  title: string;
  to?: Goal;
  /** Put the destination in a GoTo action, as many programs do. */
  action?: boolean;
  web?: string;
  folded?: boolean;
  children?: Line[];
}
interface Sample {
  pages: number;
  outline?: Line[];
  links?: Array<{ on: number; to: Goal; action?: boolean }>;
  /** Named destinations in the name tree, by name. */
  names?: Record<string, number>;
  /** Named destinations in the older form: a dictionary in the catalog. */
  oldNames?: Record<string, number>;
  firstWidth?: number;
}

/** A PDF whose page N is N - 1 points wider than the first, with the given contents and links. */
async function createPdf(sample: Sample): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  const { context, catalog } = document;
  const pages: PDFRef[] = [];
  for (let page = 0; page < sample.pages; page += 1) {
    pages.push(document.addPage([(sample.firstWidth ?? 300) + page, 400]).ref);
  }
  const explicit = (page: number) =>
    context.obj([pages[page - 1], PDFName.of("XYZ"), 10, 350 + page, null]);
  const goal = (to: Goal) =>
    typeof to === "number" ? explicit(to) : typeof to === "string" ? PDFString.of(to) : to;
  const target = (line: { to?: Goal; action?: boolean; web?: string }) => {
    if (line.web) return { A: { S: "URI", URI: PDFString.of(line.web) } };
    if (line.to === undefined) return {};
    return line.action ? { A: { S: "GoTo", D: goal(line.to) } } : { Dest: goal(line.to) };
  };

  const write = (lines: Line[], parent: PDFRef) => {
    const refs = lines.map(() => context.nextRef());
    lines.forEach((line, index) => {
      const dict = context.obj({
        Title: PDFHexString.fromText(line.title),
        Parent: parent,
        ...target(line),
      });
      if (index > 0) dict.set(PDFName.of("Prev"), refs[index - 1]);
      if (index < refs.length - 1) dict.set(PDFName.of("Next"), refs[index + 1]);
      if (line.children) {
        const children = write(line.children, refs[index]);
        dict.set(PDFName.of("First"), children[0]);
        dict.set(PDFName.of("Last"), children[children.length - 1]);
        dict.set(PDFName.of("Count"), context.obj((line.folded ? -1 : 1) * children.length));
      }
      context.assign(refs[index], dict);
    });
    return refs;
  };
  if (sample.outline) {
    const root = context.nextRef();
    const refs = write(sample.outline, root);
    context.assign(root, context.obj({ First: refs[0], Last: refs[refs.length - 1] }));
    catalog.set(PDFName.of("Outlines"), root);
  }
  for (const link of sample.links ?? []) {
    const page = document.getPage(link.on - 1);
    const annotation = context.register(
      context.obj({
        Type: "Annot",
        Subtype: "Link",
        Rect: [10, 10, 50, 20],
        P: page.ref,
        ...target(link),
      }),
    );
    page.node.addAnnot(annotation);
  }
  if (sample.names) {
    const sorted = Object.keys(sample.names).sort();
    const leaf = context.register(
      context.obj({
        Limits: [PDFString.of(sorted[0]), PDFString.of(sorted[sorted.length - 1])],
        Names: Object.entries(sample.names).flatMap(([name, page]) => [
          // Written in hex here and as plain text where it is used: the same name.
          PDFHexString.of(Buffer.from(name).toString("hex")),
          context.obj({ D: explicit(page) }),
        ]),
      }),
    );
    catalog.set(PDFName.of("Names"), context.obj({ Dests: { Kids: [leaf] } }));
  }
  if (sample.oldNames) {
    const entries = Object.entries(sample.oldNames).map(([name, page]) => [name, explicit(page)]);
    catalog.set(PDFName.of("Dests"), context.obj(Object.fromEntries(entries)));
  }
  return document.save();
}

async function read<T>(
  bytes: Uint8Array,
  inspect: (pdf: PDFDocumentProxy) => Promise<T>,
): Promise<T> {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  try {
    return await inspect((await task.promise) as unknown as PDFDocumentProxy);
  } finally {
    await task.destroy();
  }
}

/** The contents as the sidebar shows them: "Title > page", with the children nested. */
const contents = (bytes: Uint8Array) => {
  const show = (entries: OutlineEntry[]): unknown[] =>
    entries.flatMap((entry) => [
      `${entry.title}${entry.folded ? " (folded)" : ""} > ${entry.target?.page ?? "-"}`,
      ...(entry.children.length ? [show(entry.children)] : []),
    ]);
  return read(bytes, async (pdf) => show(await loadOutline(pdf)));
};

/** For each page, the pages its links lead to. */
const links = (bytes: Uint8Array) =>
  read(bytes, async (pdf) => {
    const result: Array<Array<number | null>> = [];
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const annotations = await (await pdf.getPage(number)).getAnnotations();
      const targets = annotations.map((link) => resolveDestination(pdf, link.dest));
      result.push((await Promise.all(targets)).map((target) => target?.page ?? null));
    }
    return result;
  });

const turn = (...sources: number[]) => sources.map((source) => ({ source, rotation: 0 }));

const book: Sample = {
  pages: 5,
  outline: [
    { title: "Cover", to: 1 },
    {
      title: "অধ্যায় ১: ভূমিকা",
      to: 2,
      folded: true,
      children: [
        { title: "1.1", to: 3, action: true },
        { title: "1.2", to: 4 },
      ],
    },
    { title: "End", to: 5 },
  ],
};

describe("the contents list after page operations", () => {
  it("survives rotating a page, with titles, nesting, folding and places", async () => {
    const output = await rearrangePages(await createPdf(book), [
      { source: 1, rotation: 90 },
      ...turn(2, 3, 4, 5),
    ]);
    expect(await contents(output)).toEqual([
      "Cover > 1",
      "অধ্যায় ১: ভূমিকা (folded) > 2",
      ["1.1 > 3", "1.2 > 4"],
      "End > 5",
    ]);
    const [cover] = await read(output, loadOutline);
    expect(cover.target?.point).toEqual([10, 351]);
  });

  it("follows reordered pages", async () => {
    const output = await rearrangePages(await createPdf(book), turn(5, 4, 3, 2, 1));
    expect(await contents(output)).toEqual([
      "Cover > 5",
      "অধ্যায় ১: ভূমিকা (folded) > 4",
      ["1.1 > 3", "1.2 > 2"],
      "End > 1",
    ]);
  });

  it("drops entries of deleted pages and moves their children up", async () => {
    const source = await createPdf(book);
    expect(await contents(await rearrangePages(source, turn(1, 3, 4, 5)))).toEqual([
      "Cover > 1",
      "1.1 > 2",
      "1.2 > 3",
      "End > 4",
    ]);
    expect(await contents(await rearrangePages(source, turn(1, 2, 5)))).toEqual([
      "Cover > 1",
      "অধ্যায় ১: ভূমিকা > 2",
      "End > 3",
    ]);
  });

  it("is cut to the pages when extracting and splitting", async () => {
    const source = await createPdf(book);
    expect(await contents(await extractPages(source, [4, 1]))).toEqual(["Cover > 2", "1.2 > 1"]);
    const parts = await splitByRanges(source, ["1", "5"]);
    expect(await contents(parts[0])).toEqual(["Cover > 1"]);
    expect(await contents(parts[1])).toEqual(["End > 1"]);
  });

  it("leads to the first copy of a page that is used twice", async () => {
    const output = await rearrangePages(await createPdf(book), turn(5, 1, 1));
    expect(await contents(output)).toEqual(["Cover > 2", "End > 1"]);
  });

  it("finds named destinations, old and new, and page numbers", async () => {
    const context = (await PDFDocument.create()).context;
    const source = await createPdf({
      pages: 4,
      names: { intro: 2 },
      oldNames: { finish: 3 },
      outline: [
        { title: "New", to: "intro" },
        { title: "New, by action", to: "intro", action: true },
        { title: "Old", to: PDFName.of("finish") },
        { title: "Number", to: context.obj([3, "Fit"]) },
      ],
    });
    expect(await contents(await rearrangePages(source, turn(4, 3, 2)))).toEqual([
      "New > 3",
      "New, by action > 3",
      "Old > 2",
      "Number > 1",
    ]);
  });

  it("keeps headings without a page while something is left under them", async () => {
    const source = await createPdf({
      pages: 2,
      outline: [
        { title: "Part A", children: [{ title: "A1", to: 1 }] },
        { title: "Part B", children: [{ title: "B1", to: 2 }] },
        { title: "Website", web: "https://example.com/" },
      ],
    });
    const output = await rearrangePages(source, turn(2));
    expect(await contents(output)).toEqual(["Part B > -", ["B1 > 1"], "Website > -"]);
    const outline = await read(output, (pdf) => pdf.getOutline());
    expect(outline[1].url).toBe("https://example.com/");
  });

  it("writes the counts other readers need to show open and folded entries", async () => {
    const output = await PDFDocument.load(
      await rearrangePages(await createPdf(book), turn(1, 2, 3, 4, 5)),
    );
    const dicts = output.context
      .enumerateIndirectObjects()
      .map(([, object]) => String(object))
      .filter((text) => text.includes("/Count") && text.includes("/First"));
    const counts = dicts.map((text) => Number(/\/Count (-?\d+)/.exec(text)?.[1]));
    // Three lines are on screen; two more hide in the folded chapter.
    expect(counts.sort()).toEqual([-2, 3]);
  });

  it("is left out when nothing of it remains, and a circular one does not hang", async () => {
    const output = await extractPages(
      await createPdf({ pages: 2, outline: [{ title: "One", to: 1 }] }),
      [2],
    );
    expect((await PDFDocument.load(output)).catalog.has(PDFName.of("Outlines"))).toBe(false);

    const document = await PDFDocument.load(await createPdf(book));
    const root = document.catalog.lookup(PDFName.of("Outlines"), PDFDict);
    const first = root.lookup(PDFName.of("First"), PDFDict);
    first.set(PDFName.of("Next"), root.get(PDFName.of("First"))!);
    expect(await contents(await rearrangePages(await document.save(), turn(1, 2)))).toEqual([
      "Cover > 1",
    ]);
  });
});

describe("the contents list of joined PDFs", () => {
  it("has the entries of every file, on their new pages", async () => {
    const names = { start: 1 };
    const output = await appendPdfs(await createPdf(book), [
      await createPdf({ pages: 2 }),
      await createPdf({ pages: 2, names, outline: [{ title: "Second", to: "start" }] }),
      await createPdf({
        pages: 1,
        names,
        outline: [{ title: "তৃতীয়", to: "start", children: [{ title: "3.1", to: 1 }] }],
      }),
    ]);
    expect(await contents(output)).toEqual([
      "Cover > 1",
      "অধ্যায় ১: ভূমিকা (folded) > 2",
      ["1.1 > 3", "1.2 > 4"],
      "End > 5",
      "Second > 8",
      "তৃতীয় > 10",
      ["3.1 > 10"],
    ]);
  });
});

describe("links between pages", () => {
  const linked: Sample = {
    pages: 3,
    names: { last: 3 },
    links: [
      { on: 1, to: 2 },
      { on: 1, to: 3, action: true },
      { on: 2, to: "last" },
      { on: 3, to: "last", action: true },
    ],
  };
  /** Every page object in the file, also ones that are not in the page list. */
  const pageObjects = async (bytes: Uint8Array) =>
    (await PDFDocument.load(bytes)).context
      .enumerateIndirectObjects()
      .filter(([, object]) => object instanceof PDFPageLeaf).length;

  it("lead to the same pages after reordering", async () => {
    const output = await rearrangePages(await createPdf(linked), turn(3, 1, 2));
    expect(await links(output)).toEqual([[1], [3, 1], [1]]);
    expect(await pageObjects(output)).toBe(3);
  });

  it("to a deleted page do nothing and do not keep that page in the file", async () => {
    const output = await rearrangePages(await createPdf(linked), turn(1, 2));
    expect(await links(output)).toEqual([[2, null], [null]]);
    expect(await pageObjects(output)).toBe(2);
  });

  it("stay inside their own file after joining", async () => {
    const source = await createPdf(linked);
    const output = await appendPdfs(source, [source]);
    expect(await links(output)).toEqual([[2, 3], [3], [3], [5, 6], [6], [6]]);
    expect(await pageObjects(output)).toBe(6);
  });
});

describe("inserting blank pages", () => {
  it("keeps the contents list and links on their pages", async () => {
    const context = (await PDFDocument.create()).context;
    const source = await createPdf({
      pages: 3,
      names: { last: 3 },
      outline: [
        { title: "One", to: 1 },
        { title: "Three", to: "last" },
        { title: "Number", to: context.obj([2, "Fit"]) },
      ],
      links: [
        { on: 1, to: 2 },
        { on: 1, to: context.obj([1, "Fit"]), action: true },
      ],
    });
    expect(await contents(source)).toEqual(["One > 1", "Three > 3", "Number > 3"]);
    const output = await insertBlankPages(source, 1, 2);
    expect(await contents(output)).toEqual(["One > 1", "Three > 5", "Number > 5"]);
    expect(await links(output)).toEqual([[4, 4], [], [], [], []]);
  });
});
