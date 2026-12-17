import type { PageEdit } from "./pdf/pdfOperations";

/** Pure helpers that turn a user action into the page list of the new PDF. */

const range = (count: number) => Array.from({ length: count }, (_, index) => index + 1);

export function deleteEdits(pageCount: number, selected: Iterable<number>): PageEdit[] {
  const removed = new Set(selected);
  if (removed.size === 0) throw new Error("Select at least one page to delete.");
  const kept = range(pageCount).filter((page) => !removed.has(page));
  if (kept.length === 0) throw new Error("A PDF must keep at least one page.");
  return kept.map((source) => ({ source, rotation: 0 }));
}

export function rotateEdits(
  pageCount: number,
  selected: Iterable<number>,
  delta: 90 | -90 | 180,
): PageEdit[] {
  const rotated = new Set(selected);
  if (rotated.size === 0) throw new Error("Select at least one page to rotate.");
  return range(pageCount).map((source) => ({
    source,
    rotation: rotated.has(source) ? delta : 0,
  }));
}

/**
 * Move the `moving` pages so they sit before page `beforePage`, or at the end
 * when `beforePage` is null. Moved pages keep their relative order.
 */
export function moveEdits(
  pageCount: number,
  moving: Iterable<number>,
  beforePage: number | null,
): PageEdit[] {
  const moved = new Set(moving);
  const block = range(pageCount).filter((page) => moved.has(page));
  const rest = range(pageCount).filter((page) => !moved.has(page));
  let insertAt = rest.length;
  if (beforePage !== null) {
    // Dropping a block onto itself means "insert before its first page that stays put".
    let target = beforePage;
    while (moved.has(target) && target <= pageCount) target += 1;
    const index = rest.indexOf(target);
    if (index !== -1) insertAt = index;
  }
  const order = [...rest.slice(0, insertAt), ...block, ...rest.slice(insertAt)];
  return order.map((source) => ({ source, rotation: 0 }));
}

/** True when the edits would produce exactly the original document. */
export function isIdentity(edits: PageEdit[], pageCount: number): boolean {
  return (
    edits.length === pageCount &&
    edits.every((edit, index) => edit.source === index + 1 && edit.rotation % 360 === 0)
  );
}

/** Suggested file name for a derived document, e.g. "report (pages 1-3).pdf". */
export function derivedFileName(name: string, suffix: string): string {
  const base = name.replace(/\.pdf$/i, "");
  return `${base} (${suffix}).pdf`;
}
