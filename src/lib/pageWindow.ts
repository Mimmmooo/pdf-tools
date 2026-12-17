export interface PageOffset {
  top: number;
  bottom: number;
}

export interface PageWindow {
  /** First and last page (one-based) to keep rendered. */
  first: number;
  last: number;
  /** The page the reader is looking at: the one crossing the top third of the view. */
  current: number;
}

/** Give the pages of each row of two the row's own top and bottom, for the book view. */
export function bookOffsets(offsets: PageOffset[]): PageOffset[] {
  return offsets.map((offset, index) => {
    const other = offsets[index % 2 === 0 ? index + 1 : index - 1] ?? offset;
    return {
      top: Math.min(offset.top, other.top),
      bottom: Math.max(offset.bottom, other.bottom),
    };
  });
}

/** First index whose page ends below `y`; pages are laid out top to bottom. */
function firstEndingBelow(offsets: PageOffset[], y: number): number {
  let low = 0;
  let high = offsets.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (offsets[middle].bottom < y) low = middle + 1;
    else high = middle;
  }
  return low;
}

/**
 * Work out which pages are near the viewport, using a binary search so that
 * scrolling stays fast in documents with thousands of pages.
 */
export function visiblePageRange(
  offsets: PageOffset[],
  scrollTop: number,
  viewportHeight: number,
  margin: number,
): PageWindow {
  if (offsets.length === 0) return { first: 1, last: 0, current: 1 };

  const first = firstEndingBelow(offsets, scrollTop - margin);
  const current = firstEndingBelow(offsets, scrollTop + viewportHeight / 3);
  const limit = scrollTop + viewportHeight + margin;
  let last = Math.max(first, current);
  while (last + 1 < offsets.length && offsets[last + 1].top <= limit) last += 1;

  return { first: first + 1, last: last + 1, current: current + 1 };
}
