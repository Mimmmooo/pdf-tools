import type { PDFDocumentProxy } from "./pdfjs";

/** A place in a PDF that a contents entry or a link leads to. */
export interface PdfTarget {
  /** One-based page number. */
  page: number;
  /** Place on the page in PDF units; null for the top of the page. */
  point: [number, number] | null;
}

/** One line of the PDF's own contents list (its "outline" or "bookmarks"). */
export interface OutlineEntry {
  /** Place in the tree, such as "0.2.1". */
  id: string;
  title: string;
  target: PdfTarget | null;
  /** The PDF asks to show this entry folded. */
  folded: boolean;
  children: OutlineEntry[];
}

type PageReference = { num: number; gen: number };
type Destination = string | unknown[] | null | undefined;

const isReference = (value: unknown): value is PageReference =>
  typeof value === "object" && value !== null && "num" in value && "gen" in value;

const numberAt = (list: unknown[], index: number): number | null =>
  typeof list[index] === "number" ? list[index] : null;

/** The point of an explicit destination, for the ways of fitting a page that name one. */
function destinationPoint(destination: unknown[]): [number, number] | null {
  const name = (destination[1] as { name?: string } | undefined)?.name;
  let left: number | null = null;
  let top: number | null = null;
  if (name === "XYZ") [left, top] = [numberAt(destination, 2), numberAt(destination, 3)];
  else if (name === "FitH" || name === "FitBH") top = numberAt(destination, 2);
  else if (name === "FitR") [left, top] = [numberAt(destination, 2), numberAt(destination, 5)];
  return top === null ? null : [left ?? 0, top];
}

/** Find the page of a destination. Null when it leads nowhere, as in a damaged PDF. */
export async function resolveDestination(
  pdf: PDFDocumentProxy,
  destination: Destination,
): Promise<PdfTarget | null> {
  try {
    const explicit =
      typeof destination === "string" ? await pdf.getDestination(destination) : destination;
    if (!Array.isArray(explicit)) return null;
    const [first] = explicit;
    const index = isReference(first) ? await pdf.getPageIndex(first) : first;
    if (typeof index !== "number" || !Number.isInteger(index)) return null;
    if (index < 0 || index >= pdf.numPages) return null;
    return { page: index + 1, point: destinationPoint(explicit) };
  } catch {
    return null;
  }
}

type RawItem = Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>[number];

/** The contents list of a PDF, with the page of every entry. Empty when it has none. */
export async function loadOutline(pdf: PDFDocumentProxy): Promise<OutlineEntry[]> {
  const convert = (items: RawItem[], parent: string): Promise<OutlineEntry[]> =>
    Promise.all(
      items.map(async (item, index) => {
        const id = parent ? `${parent}.${index}` : String(index);
        const [target, children] = await Promise.all([
          resolveDestination(pdf, item.dest),
          convert(item.items ?? [], id),
        ]);
        const title = item.title.replace(/\s+/g, " ").trim() || "Untitled";
        return { id, title, target, folded: (item.count ?? 0) < 0, children };
      }),
    );
  return convert((await pdf.getOutline()) ?? [], "");
}

/** Every entry in reading order. */
export const flattenOutline = (entries: OutlineEntry[]): OutlineEntry[] =>
  entries.flatMap((entry) => [entry, ...flattenOutline(entry.children)]);

/**
 * The section a page belongs to: the first one that starts on the page, or else the last one
 * that starts before it.
 */
export function sectionOfPage(flat: OutlineEntry[], page: number): OutlineEntry | null {
  let best: OutlineEntry | null = null;
  for (const entry of flat) {
    const start = entry.target?.page;
    if (start === undefined || start > page) continue;
    const bestStart = best?.target?.page ?? 0;
    if (start > bestStart || (start === bestStart && start < page)) best = entry;
  }
  return best;
}

/** The entry itself, or the folded one around it that is on screen instead. */
export function visibleEntry(id: string, folded: ReadonlySet<string>): string {
  const parts = id.split(".");
  for (let length = 1; length < parts.length; length += 1) {
    const parent = parts.slice(0, length).join(".");
    if (folded.has(parent)) return parent;
  }
  return id;
}
