import type { Box } from "./annotations";

/** The fields of a pdf.js text item that search needs. */
export interface SearchTextItem {
  str: string;
  /** [a, b, c, d, e, f]: e/f are the start of the baseline, d the font height. */
  transform: number[];
  width: number;
  height: number;
  hasEOL?: boolean;
  /** Where the whole item is drawn, when that is known better than from the fields above. */
  box?: Box;
}

interface Span {
  start: number;
  end: number;
  item: SearchTextItem;
}

/** A page's text joined into one string, remembering which item each character came from. */
export interface PageTextIndex {
  text: string;
  spans: Span[];
  /** Offsets where each line starts, in order. */
  lineStarts: number[];
}

export interface SearchHit {
  page: number;
  /** One-based line number on the page, counted in reading order. */
  line: number;
  start: number;
  end: number;
  /** Where the match is drawn, in PDF user space (one box per text item it covers). */
  boxes: Box[];
  before: string;
  match: string;
  after: string;
}

/**
 * Join a page's text items. Items on the same line are separated by a space when there is a
 * visible gap between them; a line break is added where pdf.js marks the end of a line.
 */
export function buildPageIndex(items: SearchTextItem[]): PageTextIndex {
  let text = "";
  const spans: Span[] = [];
  const lineStarts = [0];
  let previous: SearchTextItem | undefined;
  for (const item of items) {
    if (previous && !previous.hasEOL && item.str && !/\s$/.test(text) && !/^\s/.test(item.str)) {
      const size = Math.abs(item.transform[3]) || item.height || 10;
      const gap = item.transform[4] - (previous.transform[4] + previous.width);
      const sameLine = Math.abs(item.transform[5] - previous.transform[5]) < size * 0.5;
      if (!sameLine || gap > size * 0.15) text += " ";
    }
    const start = text.length;
    text += item.str;
    spans.push({ start, end: text.length, item });
    if (item.hasEOL) {
      text += "\n";
      lineStarts.push(text.length);
    }
    previous = item;
  }
  return { text, spans, lineStarts };
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Signs typed one way and printed or read another: straight and curly quotes, dashes. */
const KINDS = ["['‘’‛`´]", '["“”„]', "[-‐‑‒–—]"];

const wordPattern = (word: string) =>
  escapeRegExp(word).replace(
    /['‘’"“”\-–—]/g,
    (sign) => KINDS.find((kind) => kind.includes(sign)) ?? sign,
  );

/**
 * A case-insensitive pattern where any run of spaces in the query matches any whitespace, and a
 * quote or a dash matches the others of its kind.
 */
export function queryPattern(query: string): RegExp | null {
  const words = query.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  return new RegExp(words.map(wordPattern).join("\\s+"), "giu");
}

function lineOf(lineStarts: number[], offset: number): number {
  let low = 0;
  let high = lineStarts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (lineStarts[middle] <= offset) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** Width of a string in any unit (only ratios are used); defaults to one unit per character. */
export type MeasureText = (text: string) => number;

/** Boxes covering characters [start, end) of the index, split by text item. */
export function matchBoxes(
  index: PageTextIndex,
  start: number,
  end: number,
  measure: MeasureText = (text) => text.length,
): Box[] {
  const boxes: Box[] = [];
  for (const span of index.spans) {
    if (span.end <= start || span.start >= end) continue;
    const { item } = span;
    if (item.box) {
      boxes.push(item.box);
      continue;
    }
    const length = Math.max(1, item.str.length);
    const from = Math.max(0, start - span.start);
    const to = Math.min(length, end - span.start);
    const [a, , , d, e, f] = item.transform;
    const height = Math.abs(d) || item.height || 10;
    const direction = a < 0 ? -1 : 1;
    // Proportional fonts: split the item's width by measured text widths, not character counts.
    const full = measure(item.str) || length;
    const x1 = e + direction * item.width * (measure(item.str.slice(0, from)) / full);
    const x2 = e + direction * item.width * (measure(item.str.slice(0, to)) / full);
    boxes.push([Math.min(x1, x2), f - height * 0.22, Math.max(x1, x2), f + height * 0.88]);
  }
  return boxes;
}

/** Every match of `query` on a page, with its line, surrounding text and boxes. */
export function searchPage(
  index: PageTextIndex,
  query: string,
  page: number,
  limit = 1000,
  measure?: MeasureText,
): SearchHit[] {
  const pattern = queryPattern(query);
  if (!pattern) return [];
  const hits: SearchHit[] = [];
  for (const found of index.text.matchAll(pattern)) {
    const start = found.index ?? 0;
    const end = start + found[0].length;
    if (end === start) continue;
    const line = lineOf(index.lineStarts, start);
    const lineStart = index.lineStarts[line];
    const lineEnd = index.text.indexOf("\n", end);
    const stop = lineEnd === -1 ? index.text.length : lineEnd;
    const beforeStart = Math.max(lineStart, start - 60);
    const afterEnd = Math.min(stop, end + 80);
    hits.push({
      page,
      line: line + 1,
      start,
      end,
      boxes: matchBoxes(index, start, end, measure),
      before: (beforeStart > lineStart ? "…" : "") + index.text.slice(beforeStart, start),
      match: index.text.slice(start, end).replace(/\s+/g, " "),
      after: index.text.slice(end, afterEnd) + (afterEnd < stop ? "…" : ""),
    });
    if (hits.length >= limit) break;
  }
  return hits;
}
