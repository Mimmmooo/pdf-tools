/**
 * Parse a user-entered PDF page selection such as "1, 3-5, 8".
 * Page numbers are one-based. The returned list preserves the user's order
 * while removing duplicate pages.
 */
export function parsePageRanges(input: string, pageCount: number): number[] {
  if (!Number.isInteger(pageCount) || pageCount < 1) {
    throw new RangeError("Page count must be a positive integer.");
  }

  const expression = input.trim();
  if (!expression) {
    throw new Error("Enter at least one page number or range.");
  }

  const selected: number[] = [];
  const seen = new Set<number>();

  for (const rawPart of expression.split(",")) {
    const part = rawPart.trim();
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
    if (!match) {
      throw new Error(`Invalid page selection: "${part}". Use values such as 1, 3-5.`);
    }

    const start = Number(match[1]);
    const end = match[2] === undefined ? start : Number(match[2]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
      throw new RangeError("Page numbers must be safe positive integers.");
    }
    if (start < 1 || end < 1) {
      throw new RangeError("Page numbers start at 1.");
    }
    if (start > end) {
      throw new RangeError(`Page range "${part}" is reversed.`);
    }
    if (end > pageCount) {
      throw new RangeError(`Page ${end} exceeds the document's ${pageCount} pages.`);
    }

    for (let page = start; page <= end; page += 1) {
      if (!seen.has(page)) {
        selected.push(page);
        seen.add(page);
      }
    }
  }

  return selected;
}

/**
 * Compress a list of one-based page numbers into a compact range string.
 * Invalid values are rejected instead of silently being omitted.
 */
export function formatPageRanges(pageNumbers: number[]): string {
  if (pageNumbers.length === 0) return "";

  const sorted = [...new Set(pageNumbers)].sort((left, right) => left - right);
  if (sorted.some((page) => !Number.isSafeInteger(page) || page < 1)) {
    throw new RangeError("Page numbers must be positive safe integers.");
  }

  const ranges: string[] = [];
  let start = sorted[0];
  let end = start;

  for (const page of sorted.slice(1)) {
    if (page === end + 1) {
      end = page;
      continue;
    }
    ranges.push(start === end ? String(start) : `${start}-${end}`);
    start = page;
    end = page;
  }

  ranges.push(start === end ? String(start) : `${start}-${end}`);
  return ranges.join(", ");
}
