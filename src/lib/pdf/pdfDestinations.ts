import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFNumber,
  PDFObjectCopier,
  PDFPage,
  PDFRef,
  PDFString,
} from "pdf-lib";
import type { PDFDocument, PDFObject } from "pdf-lib";

/** Destinations by name. The keys hold one character per byte of the name. */
type NamedDestinations = Map<string, PDFArray>;

/** A contents entry that is already copied, apart from its place in the tree. */
export interface CopiedEntry {
  dict: PDFDict;
  folded: boolean;
  children: CopiedEntry[];
}

const key = (name: string) => PDFName.of(name);

function nameKey(value: PDFObject | undefined): string | null {
  if (value instanceof PDFString || value instanceof PDFHexString || value instanceof PDFName) {
    return Array.from(value.asBytes(), (byte) => String.fromCharCode(byte)).join("");
  }
  return null;
}

function childDict(parent: PDFDict | undefined, name: string): PDFDict | undefined {
  const value = parent?.lookup(key(name));
  return value instanceof PDFDict ? value : undefined;
}

/** The array of a destination that is not a name: [page, way of fitting, place…]. */
function explicitDestination(value: PDFObject | undefined): PDFArray | null {
  const array = value instanceof PDFDict ? value.lookup(key("D")) : value;
  return array instanceof PDFArray ? array : null;
}

/** Named destinations, from the name tree and from the dictionary older PDFs have instead. */
function readNames(document: PDFDocument): NamedDestinations {
  const names: NamedDestinations = new Map();
  const add = (name: string | null, value: PDFObject | undefined) => {
    const destination = explicitDestination(value);
    if (name !== null && destination) names.set(name, destination);
  };
  const old = childDict(document.catalog, "Dests");
  for (const name of old?.keys() ?? []) add(nameKey(name), old?.lookup(name));

  const seen = new Set<PDFDict>();
  const visit = (node: PDFObject | undefined) => {
    if (!(node instanceof PDFDict) || seen.has(node)) return;
    seen.add(node);
    const pairs = node.lookup(key("Names"));
    if (pairs instanceof PDFArray) {
      for (let index = 0; index + 1 < pairs.size(); index += 2) {
        add(nameKey(pairs.lookup(index)), pairs.lookup(index + 1));
      }
    }
    const kids = node.lookup(key("Kids"));
    if (kids instanceof PDFArray) {
      for (let index = 0; index < kids.size(); index += 1) visit(kids.lookup(index));
    }
  };
  visit(childDict(childDict(document.catalog, "Names"), "Dests"));
  return names;
}

/** The "go to" action of a link or contents entry. */
function goToAction(dict: PDFDict): PDFDict | undefined {
  const action = childDict(dict, "A");
  return action?.lookup(key("S")) === key("GoTo") ? action : undefined;
}

/**
 * Where a link or contents entry leads in its own PDF: undefined when it does not name a place,
 * null when the place does not exist.
 */
function destinationOf(dict: PDFDict, names: NamedDestinations): PDFArray | null | undefined {
  const value = dict.lookup(key("Dest")) ?? goToAction(dict)?.lookup(key("D"));
  if (value === undefined) return undefined;
  const name = nameKey(value);
  return name === null ? explicitDestination(value) : (names.get(name) ?? null);
}

/** The entries next to each other under `parent`. Stops when a damaged list runs in a circle. */
function entriesUnder(parent: PDFDict | undefined, seen: Set<PDFDict>): PDFDict[] {
  const entries: PDFDict[] = [];
  let entry = childDict(parent, "First");
  while (entry && !seen.has(entry)) {
    seen.add(entry);
    entries.push(entry);
    entry = childDict(entry, "Next");
  }
  return entries;
}

function annotationsOf(page: PDFPage): PDFDict[] {
  const list = page.node.lookup(key("Annots"));
  if (!(list instanceof PDFArray)) return [];
  return Array.from({ length: list.size() }, (_, index) => list.lookup(index)).filter(
    (annotation) => annotation instanceof PDFDict,
  );
}

/**
 * Some PDFs name the page of a destination by its number. Refer to the page itself instead, so
 * the destination stays right when pages move.
 */
export function pinDestinations(document: PDFDocument): void {
  const pages = document.getPages();
  const names = readNames(document);
  const pin = (destination: PDFArray | null | undefined) => {
    const page = destination?.size() ? destination.lookup(0) : undefined;
    const target = page instanceof PDFNumber ? pages[page.asNumber()] : undefined;
    if (target) destination?.set(0, target.ref);
  };

  names.forEach(pin);
  for (const page of pages) {
    for (const annotation of annotationsOf(page)) pin(destinationOf(annotation, names));
  }
  const seen = new Set<PDFDict>();
  const visit = (parent: PDFDict | undefined) => {
    for (const entry of entriesUnder(parent, seen)) {
      pin(destinationOf(entry, names));
      visit(entry);
    }
  };
  visit(childDict(document.catalog, "Outlines"));
}

/**
 * Add the pages of `source` with these zero-based indices to the end of `output`, in this order.
 * Links between them lead to the copies; links to other pages of `source` lose their target.
 * Returns the pages, and the part of the contents list that belongs to them for writeOutline.
 *
 * pdf-lib's own copyPages follows a link into the page it leads to, and puts a hidden second copy
 * of that page in the output. `source` is changed, so it cannot be used afterwards.
 */
export function copyPagesWithLinks(
  source: PDFDocument,
  output: PDFDocument,
  indices: number[],
): { pages: PDFPage[]; outline: CopiedEntry[] } {
  pinDestinations(source);
  const names = readNames(source);
  const sourcePages = source.getPages();
  const chosen = indices.map((index) => sourcePages[index]);
  const kept = new Set<PDFObject>(chosen.map((page) => page.ref));
  const isKept = (destination: PDFArray) => destination.size() > 0 && kept.has(destination.get(0));

  for (const annotation of new Set(chosen.flatMap(annotationsOf))) {
    const destination = destinationOf(annotation, names);
    if (destination === undefined) continue;
    const action = goToAction(annotation);
    if (!destination || !isKept(destination)) {
      annotation.delete(key("Dest"));
      if (action) annotation.delete(key("A"));
    } else if (annotation.has(key("Dest"))) {
      annotation.set(key("Dest"), destination);
    } else {
      action?.set(key("D"), destination);
      // The same place in the document's structure, which is not copied.
      action?.delete(key("SD"));
    }
  }

  // With the pages out of the way, whatever refers to a page is copied without its content.
  for (const page of sourcePages) source.context.assign(page.ref, PDFNull);
  const copier = PDFObjectCopier.for(source.context, output.context);
  const used = new Set<PDFPage>();
  const pages = chosen.map((page) => {
    const node = copier.copy(page.node);
    // References lead to the first copy of a page.
    const ref = used.has(page) ? output.context.nextRef() : copier.copy(page.ref);
    used.add(page);
    output.context.assign(ref, node);
    return output.addPage(PDFPage.of(node, ref, output));
  });

  const seen = new Set<PDFDict>();
  const copyEntries = (parent: PDFDict | undefined): CopiedEntry[] =>
    entriesUnder(parent, seen).flatMap((entry) => {
      const children = copyEntries(entry);
      const destination = destinationOf(entry, names);
      const leadsToPage = destination?.size() && destination.get(0) instanceof PDFRef;
      if (destination && leadsToPage && !isKept(destination)) return children;
      // A heading without a page of its own goes when everything under it is gone.
      if (!destination && children.length === 0 && entry.has(key("First"))) return [];

      const dict = output.context.obj({});
      for (const name of ["Title", "C", "F"]) {
        const value = entry.get(key(name));
        if (value) dict.set(key(name), copier.copy(value));
      }
      const action = entry.get(key("A"));
      if (destination) dict.set(key("Dest"), copier.copy(destination));
      else if (destination === undefined && action) dict.set(key("A"), copier.copy(action));
      const count = entry.lookup(key("Count"));
      const folded = count instanceof PDFNumber && count.asNumber() < 0;
      return [{ dict, folded, children }];
    });
  return { pages, outline: copyEntries(childDict(source.catalog, "Outlines")) };
}

/** Give `output` a contents list of these entries. */
export function writeOutline(output: PDFDocument, entries: CopiedEntry[]): void {
  if (entries.length === 0) return;
  const { context } = output;
  /** Link the entries to each other; returns how many lines show when `parent` is open. */
  const write = (parent: PDFDict, parentRef: PDFRef, children: CopiedEntry[]): number => {
    const refs = children.map(({ dict }) => context.register(dict));
    let lines = children.length;
    children.forEach((child, index) => {
      child.dict.set(key("Parent"), parentRef);
      if (index > 0) child.dict.set(key("Prev"), refs[index - 1]);
      if (index < refs.length - 1) child.dict.set(key("Next"), refs[index + 1]);
      if (child.children.length === 0) return;
      const inside = write(child.dict, refs[index], child.children);
      // A negative count means folded.
      child.dict.set(key("Count"), context.obj(child.folded ? -inside : inside));
      if (!child.folded) lines += inside;
    });
    parent.set(key("First"), refs[0]);
    parent.set(key("Last"), refs[refs.length - 1]);
    return lines;
  };
  const root = context.obj({ Type: "Outlines" });
  const rootRef = context.register(root);
  root.set(key("Count"), context.obj(write(root, rootRef, entries)));
  output.catalog.set(key("Outlines"), rootRef);
}
