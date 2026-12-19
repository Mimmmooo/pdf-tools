/**
 * Rebuild a PDF page as flowing, editable document content (paragraphs, headings, lists,
 * tables and pictures) and write it as HTML that LibreOffice turns into a Word document.
 * Pure functions: the pdf.js side is in pdfToWord.ts.
 */

import { isMathFont } from "./pageFigures";
import { findGrids } from "./ruledTables";
import type { GridCell, Segment } from "./ruledTables";
import { baselineTolerance, byLineOrder, isBrokenWord, mainSize } from "./textLayout";

/** A run of text with its style, in PDF units (y from the bottom, baseline). */
export interface StyledPiece {
  text: string;
  x: number;
  y: number;
  width: number;
  size: number;
  font: string;
  bold: boolean;
  italic: boolean;
  underline?: boolean;
  strike?: boolean;
  /** Text colour as #rrggbb. */
  color?: string;
  /** Colour of a box drawn behind the text, such as a highlight (#rrggbb). */
  background?: string;
  /** Small text raised above or lowered below the line. */
  script?: "super" | "sub";
  /** Set in a font for formulas. */
  math?: boolean;
}

export interface PageImage {
  /** data: URL of the cropped picture. */
  src: string;
  x: number;
  /** Bottom edge. */
  y: number;
  width: number;
  height: number;
}

/** A filled rectangle drawn on the page (a coloured box behind text, or the background). */
export interface PageFill {
  x: number;
  /** Bottom edge. */
  y: number;
  width: number;
  height: number;
  /** #rrggbb */
  color: string;
}

export interface PageContent {
  width: number;
  height: number;
  pieces: StyledPiece[];
  images: PageImage[];
  /** Filled rectangles, in drawing order (later ones are on top). */
  fills?: PageFill[];
  /** Straight lines, which draw tables. */
  segments?: Segment[];
}

/** A cell of a table drawn with lines. */
export interface WordCell {
  rowSpan: number;
  colSpan: number;
  /** Width in points. */
  width: number;
  paragraphs: Array<{ runs: Run[]; align: Align }>;
  images: PageImage[];
  shade?: string;
  middle: boolean;
}

export interface Run {
  text: string;
  size: number;
  font: string;
  bold: boolean;
  italic: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string;
  /** Highlight or shading behind the text (#rrggbb). */
  background?: string;
  script?: "super" | "sub";
}

/**
 * PDFs have no underlined or struck-through text: those lines are drawn as thin bars. Mark the
 * pieces that have such a bar just under their baseline (underline) or through their middle
 * (strikethrough). `rules` are thin horizontal bars and lines in the same units as the pieces.
 */
export function markDecorations(pieces: StyledPiece[], rules: PageFill[]) {
  if (rules.length === 0) return;
  const words = pieces.filter((piece) => piece.text.trim() && piece.width > 0);
  for (const rule of rules) {
    const offsetOf = (piece: StyledPiece) => rule.y + rule.height / 2 - piece.y;
    const overlapOf = (piece: StyledPiece) =>
      Math.min(piece.x + piece.width, rule.x + rule.width) - Math.max(piece.x, rule.x);
    const touched = words.filter(
      (piece) =>
        rule.height <= Math.max(2.5, piece.size * 0.15) &&
        overlapOf(piece) >= piece.width * 0.6 &&
        offsetOf(piece) >= -piece.size * 0.4 &&
        offsetOf(piece) <= piece.size * 0.45,
    );
    if (touched.length === 0) continue;
    // An underline ends with its words; a line running well past them is a border or a rule.
    const left = Math.min(...touched.map((piece) => piece.x));
    const right = Math.max(...touched.map((piece) => piece.x + piece.width));
    const size = Math.max(...touched.map((piece) => piece.size));
    if (rule.x < left - size || rule.x + rule.width > right + size) continue;
    for (const piece of touched) {
      const offset = offsetOf(piece);
      if (offset <= piece.size * 0.05) piece.underline = true;
      else if (offset >= piece.size * 0.15) piece.strike = true;
    }
  }
}

interface Line {
  y: number;
  x: number;
  right: number;
  size: number;
  pieces: StyledPiece[];
}

export type Align = "left" | "center" | "right" | "justify";

export type Block =
  | {
      kind: "paragraph";
      top: number;
      runs: Run[];
      align: Align;
      indent: number;
      spaceBefore: number;
      heading: number;
      list: "bullet" | "number" | null;
      /** For list items: where the text starts, from the left margin. */
      textStart?: number;
      /** Line spacing as a multiple of the font size, for paragraphs of several lines. */
      lineHeight?: number;
      /** Colour of a box drawn behind the paragraph (#rrggbb). */
      shade?: string;
    }
  | {
      kind: "table";
      top: number;
      rows: Run[][][];
      widths: number[];
      spaceBefore: number;
      /** Each cell's background colour (#rrggbb), if it has one. */
      shades?: Array<Array<string | undefined>>;
    }
  | {
      kind: "grid";
      top: number;
      /** Where the table starts, from the left margin. */
      indent: number;
      widths: number[];
      /** The cells that start in each row. */
      rows: WordCell[][];
      heights: number[];
      color: string;
      spaceBefore: number;
    }
  | {
      kind: "image";
      top: number;
      image: PageImage;
      align: Align;
      spaceBefore: number;
      /** Pictures side by side with this one (this one included), left to right. */
      row?: PageImage[];
    };

const MONO_FONT = /courier|mono|consol|menlo|code/i;
const BULLET = /^\s*([•◦▪●‣·\-–*■□➢✓])\s*/;
const NUMBERED = /^\s*(\(?\d{1,3}[.)]|[a-z][.)])\s+/i;

/** Group pieces into lines (same baseline) ordered top to bottom. */
export function groupStyledLines(pieces: StyledPiece[]): Line[] {
  const sorted = pieces.filter((piece) => piece.text.length > 0).sort(byLineOrder);
  const lines: Line[] = [];
  for (const piece of sorted) {
    let line: Line | undefined;
    let distance = Infinity;
    for (const candidate of lines) {
      const offset = Math.abs(candidate.y - piece.y);
      if (
        offset <= baselineTolerance(piece.size, candidate.size) &&
        offset < distance &&
        // A piece far to the side on the same baseline in a two-column page is not this line.
        piece.x <= candidate.right + piece.size * 12
      ) {
        line = candidate;
        distance = offset;
      }
    }
    if (line) {
      line.pieces.push(piece);
      line.size = Math.max(line.size, piece.size);
      line.x = Math.min(line.x, piece.x);
      line.right = Math.max(line.right, piece.x + piece.width);
    } else {
      lines.push({
        y: piece.y,
        x: piece.x,
        right: piece.x + piece.width,
        size: piece.size,
        pieces: [piece],
      });
    }
  }
  for (const line of lines) {
    line.pieces.sort((a, b) => a.x - b.x);
    line.size = mainSize(line.pieces);
    for (const [index, piece] of line.pieces.entries()) {
      const shift = piece.y - line.y;
      if (
        piece.size < line.size * 0.8 &&
        Math.abs(shift) > piece.size * 0.15 &&
        piece.text.trim()
      ) {
        line.pieces[index] = { ...piece, script: shift > 0 ? "super" : "sub" };
      }
    }
  }
  return lines.sort((a, b) => b.y - a.y);
}

const sameStyle = (a: Run, b: StyledPiece) =>
  a.font === b.font &&
  a.bold === b.bold &&
  a.italic === b.italic &&
  Boolean(a.underline) === Boolean(b.underline) &&
  Boolean(a.strike) === Boolean(b.strike) &&
  a.color === b.color &&
  a.background === b.background &&
  a.script === b.script &&
  Math.abs(a.size - b.size) < 0.6;

/** The line's text as styled runs, with spaces where pieces are apart. */
export function lineRuns(pieces: StyledPiece[]): Run[] {
  const runs: Run[] = [];
  let end = -Infinity;
  for (const piece of pieces) {
    const gap = piece.x - end;
    const last = runs.at(-1);
    let text = piece.text;
    if (last && gap > piece.size * 0.15 && !/\s$/.test(last.text) && !/^\s/.test(text)) {
      text = ` ${text}`;
    }
    if (last && sameStyle(last, piece)) {
      last.text += text;
    } else {
      runs.push({
        text,
        size: piece.size,
        font: piece.font,
        bold: piece.bold,
        italic: piece.italic,
        underline: piece.underline,
        strike: piece.strike,
        color: piece.color,
        background: piece.background,
        script: piece.script,
      });
    }
    end = piece.x + piece.width;
  }
  return runs;
}

/**
 * Cells of a line: groups of pieces separated by wide gaps. Many PDFs fill the space between
 * table cells with a single wide space character, which counts as a gap too.
 */
function lineCells(line: Line): StyledPiece[][] {
  const cells: StyledPiece[][] = [];
  let end = -Infinity;
  let split = false;
  for (const piece of line.pieces) {
    if (!piece.text.trim()) {
      if (piece.width > piece.size * 0.45) split = true;
      continue;
    }
    if (!cells.length || split || piece.x - end > Math.max(piece.size * 1.6, 12)) cells.push([]);
    cells.at(-1)!.push(piece);
    end = piece.x + piece.width;
    split = false;
  }
  return cells;
}

const cellText = (cell: StyledPiece[]) =>
  cell
    .map((piece) => piece.text)
    .join("")
    .trim();

/** A line that looks like a table row: a few short cells (a bulleted line is not one). */
function rowCells(line: Line): StyledPiece[][] | null {
  // Code lines up in columns too, but it is not a table.
  const words = line.pieces.filter((piece) => piece.text.trim());
  if (words.length && words.every((piece) => MONO_FONT.test(piece.font))) return null;
  const cells = lineCells(line);
  if (cells.length < 2 || cells.length > 10) return null;
  if (cells[0].length === 1 && isBulletPiece(cells[0][0])) return null;
  // "2.1" in front of a title is the number of a section.
  const [first, second] = cells;
  if (
    cells.length === 2 &&
    /^\d{1,2}(\.\d{1,2})*\.?$/.test(cellText(first)) &&
    second[0].x - (first.at(-1)!.x + first.at(-1)!.width) < first[0].size * 2.5
  ) {
    return null;
  }
  // The parts of formulas under each other line up at their signs.
  if (cells.some((cell) => /^[=≤≥≈≡<>+−±]/.test(cellText(cell)))) return null;
  // "1." or "a)" in front of text is a numbered list, not a table.
  if (/^\(?(\d{1,3}|[a-z])[.)]$/i.test(cellText(cells[0]))) return null;
  return cells.every((cell) => cellText(cell).length <= 48) ? cells : null;
}

/**
 * Split a line into the given table columns (left edges), or null when its text does not
 * start at those columns. Used for header and other rows whose cells sit close together.
 */
function splitAtColumns(line: Line, columns: number[]): StyledPiece[][] | null {
  const cells: StyledPiece[][] = columns.map(() => []);
  const tolerance = 3;
  let previousColumn = -1;
  for (const piece of line.pieces) {
    if (!piece.text.trim()) continue;
    let column = -1;
    columns.forEach((left, index) => {
      if (piece.x >= left - tolerance) column = index;
    });
    if (column < 0) return null;
    // Text that moves into a new column must start at that column's edge.
    if (column !== previousColumn && Math.abs(piece.x - columns[column]) > tolerance) {
      column = previousColumn;
      if (column < 0) return null;
    }
    cells[column].push(piece);
    previousColumn = column;
  }
  const filled = cells.filter((cell) => cell.length > 0).length;
  if (filled < 2 || cells[0].length === 0) return null;
  return cells.every((cell) => cellText(cell).length <= 48) ? cells : null;
}

interface TableSpan {
  end: number;
  rows: StyledPiece[][][];
  /** Left edges of the columns. */
  columns: number[];
  /** Column widths in points. */
  widths: number[];
}

/** Find tables: runs of lines whose cells line up in the same columns. */
function findTables(lines: Line[]): Map<number, TableSpan> {
  const tables = new Map<number, TableSpan>();
  const rows = lines.map(rowCells);
  const close = (upper: Line, lower: Line) => upper.y - lower.y < lower.size * 3;
  let index = 0;
  while (index < lines.length) {
    const cells = rows[index];
    if (!cells) {
      index += 1;
      continue;
    }
    const columns = cells.map((cell) => cell[0].x);
    const slotOf = (x: number) => {
      let best = -1;
      columns.forEach((left, column) => {
        if (
          Math.abs(x - left) < 24 &&
          (best < 0 || Math.abs(x - left) < Math.abs(x - columns[best]))
        ) {
          best = column;
        }
      });
      return best;
    };
    const tableRows: StyledPiece[][][] = [cells];
    let end = index + 1;
    while (end < lines.length && close(lines[end - 1], lines[end])) {
      const candidate = rows[end];
      if (candidate) {
        // A row may leave cells empty, but what it has must sit in the table's columns.
        const slots = candidate.map((cell) => slotOf(cell[0].x));
        if (slots.some((slot, at) => slot < 0 || (at > 0 && slot <= slots[at - 1]))) break;
        const row: StyledPiece[][] = columns.map(() => []);
        candidate.forEach((cell, at) => (row[slots[at]] = cell));
        tableRows.push(row);
        end += 1;
        continue;
      }
      // Text of one cell that wraps onto the next line.
      const wrapped = lineCells(lines[end]);
      const slot = wrapped.length === 1 ? slotOf(wrapped[0][0].x) : -1;
      if (slot <= 0) break;
      const cell = tableRows.at(-1)![slot];
      const [first, ...rest] = wrapped[0];
      cell.push(cell.length ? { ...first, text: ` ${first.text.trimStart()}` } : first, ...rest);
      end += 1;
    }
    if (tableRows.length < 2) {
      index += 1;
      continue;
    }
    // Header rows above (and rows below) whose cells sit too close to split on their own.
    let start = index;
    while (start > 0 && close(lines[start - 1], lines[start])) {
      const split = splitAtColumns(lines[start - 1], columns);
      if (!split || [...tables.values()].some((table) => table.end > start - 1)) break;
      tableRows.unshift(split);
      start -= 1;
    }
    while (end < lines.length && close(lines[end - 1], lines[end])) {
      const split = splitAtColumns(lines[end], columns);
      if (!split) break;
      tableRows.push(split);
      end += 1;
    }
    const right = Math.max(...lines.slice(start, end).map((line) => line.right)) + 6;
    const widths = columns.map((left, column) =>
      Math.max(24, (columns[column + 1] ?? right) - left),
    );
    tables.set(start, { end, rows: tableRows, columns, widths });
    index = end;
  }
  return tables;
}

/** Where the text of a list item starts, after its bullet or number. */
function listTextStart(line: Line, list: "bullet" | "number", glyphBullet: boolean): number {
  const words = line.pieces.filter((piece) => piece.text.trim());
  if (!words.length) return line.x;
  if (glyphBullet) return words[0].x;
  if (list === "number" && words.length > 1 && /^\(?\w{1,3}[.)]$/.test(words[0].text.trim())) {
    return words[1].x;
  }
  return words[0].x + words[0].size;
}

/** Bullet glyphs: bullet characters, or a lone symbol-font or private-use character. */
function isBulletPiece(piece: StyledPiece | undefined): boolean {
  if (!piece) return false;
  const text = piece.text.trim();
  if (text.length !== 1) return false;
  return (
    BULLET.test(text) || /[\uE000-\uF8FF]/.test(text) || /symbol|wingding|dingbat/i.test(piece.font)
  );
}

const runsText = (runs: Run[]) => runs.map((run) => run.text).join("");

function appendRuns(target: Run[], runs: Run[]) {
  for (const run of runs) {
    const last = target.at(-1);
    if (
      last &&
      last.font === run.font &&
      last.bold === run.bold &&
      last.italic === run.italic &&
      Boolean(last.underline) === Boolean(run.underline) &&
      Boolean(last.strike) === Boolean(run.strike) &&
      last.color === run.color &&
      last.background === run.background &&
      last.script === run.script
    ) {
      if (Math.abs(last.size - run.size) < 0.6) {
        last.text += run.text;
        continue;
      }
    }
    target.push({ ...run });
  }
}

/** Most common rounded value. */
function mode(values: number[]): number {
  const counts = new Map<number, number>();
  for (const value of values) {
    const key = Math.round(value * 2) / 2;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let best = 0;
  let bestCount = -1;
  for (const [value, count] of counts) {
    if (count > bestCount) [best, bestCount] = [value, count];
  }
  return best;
}

export interface Margins {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Page margins from where the text and pictures are, within sensible limits. */
export function estimateMargins(pages: PageContent[]): Margins {
  // Each edge with a weight: long lines of text count more than the many short cells of a table.
  const lefts: Array<[number, number]> = [];
  const rights: Array<[number, number]> = [];
  const tops: Array<[number, number]> = [];
  const bottoms: Array<[number, number]> = [];
  for (const page of pages) {
    for (const piece of page.pieces) {
      const weight = piece.text.trim().length;
      if (!weight) continue;
      lefts.push([piece.x, weight]);
      rights.push([page.width - (piece.x + piece.width), weight]);
      tops.push([page.height - (piece.y + piece.size), 1]);
      bottoms.push([piece.y - piece.size * 0.3, 1]);
    }
    for (const image of page.images) {
      lefts.push([image.x, 20]);
      rights.push([page.width - image.x - image.width, 20]);
      tops.push([page.height - image.y - image.height, 1]);
      bottoms.push([image.y, 1]);
    }
  }
  const low = (values: Array<[number, number]>, fallback: number) => {
    if (values.length === 0) return fallback;
    const sorted = [...values].sort((a, b) => a[0] - b[0]);
    const total = sorted.reduce((sum, [, weight]) => sum + weight, 0);
    // Ignore a few stray items (page numbers, footers) at the very edge.
    let seen = 0;
    for (const [value, weight] of sorted) {
      seen += weight;
      if (seen > total * 0.005) return value;
    }
    return sorted.at(-1)![0];
  };
  const clamp = (value: number) => Math.max(18, Math.min(108, value));
  return {
    left: clamp(low(lefts, 72)),
    right: clamp(low(rights, 72)),
    top: clamp(low(tops, 72)),
    bottom: clamp(low(bottoms, 72)),
  };
}

/** Heading level from size and weight relative to the body text, or 0. */
export function headingFor(size: number, bold: boolean, body: number, shortText: boolean): number {
  if (!shortText || body <= 0) return 0;
  const ratio = size / body;
  if (ratio >= 1.7) return 1;
  if (ratio >= 1.35) return 2;
  if (ratio >= 1.12 || (bold && ratio >= 1.0 && shortText)) return 3;
  return 0;
}

function alignmentOf(line: Line, page: PageContent, margins: Margins): Align {
  const contentLeft = margins.left;
  const contentRight = page.width - margins.right;
  const leftGap = line.x - contentLeft;
  const rightGap = contentRight - line.right;
  const width = contentRight - contentLeft;
  if (leftGap > width * 0.08 && Math.abs(leftGap - rightGap) < Math.max(12, width * 0.04)) {
    return "center";
  }
  if (leftGap > width * 0.35 && rightGap < width * 0.04) return "right";
  return "left";
}

/** The content of one cell of a drawn table. */
function wordCell(
  cell: GridCell<StyledPiece>,
  images: PageImage[],
  shade: string | undefined,
): WordCell {
  const lines = groupStyledLines(cell.pieces).filter((line) =>
    line.pieces.some((piece) => piece.text.trim()),
  );
  const width = cell.right - cell.left;
  const ends = (line: Line) => {
    const words = line.pieces.filter((piece) => piece.text.trim());
    return {
      left: words[0].x - cell.left,
      right: cell.right - Math.max(...words.map((piece) => piece.x + piece.width)),
    };
  };
  const alignOf = (line: Line): Align => {
    const { left, right } = ends(line);
    if (left > 8 && Math.abs(left - right) < Math.max(4, width * 0.06)) return "center";
    return left > width * 0.3 && right < 12 ? "right" : "left";
  };
  const paragraphs: WordCell["paragraphs"] = [];
  lines.forEach((line, index) => {
    const runs = lineRuns(line.pieces).map((run) =>
      run.background === shade ? { ...run, background: undefined } : run,
    );
    const previous = lines[index - 1];
    const firstWord = line.pieces.find((piece) => piece.text.trim())!;
    const room = /\s/.test(firstWord.text.trim())
      ? (firstWord.width * firstWord.text.trim().search(/\s/)) / firstWord.text.trim().length
      : firstWord.width;
    // The next line goes on when its first word had no room on the line before.
    const wraps =
      previous &&
      previous.y - line.y < Math.max(previous.size, line.size) * 1.7 &&
      ends(previous).right - 4 < room + line.size * 0.6 &&
      !isBulletPiece(firstWord);
    const last = paragraphs.at(-1);
    if (wraps && last) {
      const tail = last.runs.at(-1);
      if (
        tail &&
        !/\s$/.test(tail.text) &&
        !isBrokenWord(cellText(previous.pieces), cellText(line.pieces))
      )
        tail.text += " ";
      appendRuns(last.runs, runs);
    } else paragraphs.push({ runs, align: alignOf(line) });
  });
  const tops = cell.top - Math.max(...lines.map((line) => line.y + line.size), -Infinity);
  const bottoms = Math.min(...lines.map((line) => line.y - line.size * 0.25), Infinity);
  return {
    rowSpan: cell.rowSpan,
    colSpan: cell.colSpan,
    width,
    paragraphs,
    images,
    shade,
    middle: lines.length > 0 && tops > 5 && Math.abs(tops - (bottoms - cell.bottom)) < tops * 0.6,
  };
}

/** Turn one page into blocks of flowing content, top to bottom. */
export function buildBlocks(
  page: PageContent,
  margins: Margins,
  bodySize: number,
  /** The document's page colour: a page of another colour shades its text with its own. */
  documentColor?: string,
): Block[] {
  const ownColor = pageBackground(page);
  const pageShade = ownColor && ownColor !== documentColor ? ownColor : undefined;
  // What is behind each piece: a highlight, a box, a table cell, or a page of its own colour.
  const pieces = page.pieces.map((piece) => ({
    ...piece,
    background: shadeAt(page, piece.x + piece.width / 2, piece.y + piece.size * 0.3) ?? pageShade,
  }));
  const { grids, rest } = findGrids(page.segments ?? [], pieces, page);
  const lines = groupStyledLines(rest);
  const tables = findTables(lines);
  const tableLines = new Set<number>();
  for (const [start, table] of tables) {
    for (let line = start; line < table.end; line += 1) tableLines.add(line);
  }
  const blocks: Block[] = [];
  const bottoms = new Map<Block, number>();
  const placedImages = new Set<PageImage>();
  for (const grid of grids) {
    const rows: WordCell[][] = grid.ys.slice(1).map(() => []);
    for (const cell of grid.cells) {
      const images = page.images.filter((image) => {
        const [x, y] = [image.x + image.width / 2, image.y + image.height / 2];
        return x > cell.left && x < cell.right && y > cell.bottom && y < cell.top;
      });
      for (const image of images) placedImages.add(image);
      const shade =
        shadeAt(page, (cell.left + cell.right) / 2, (cell.top + cell.bottom) / 2) ?? pageShade;
      rows[cell.row].push(wordCell(cell, images, shade));
    }
    const block: Block = {
      kind: "grid",
      top: grid.ys[0],
      indent: grid.xs[0] - margins.left,
      widths: grid.xs.slice(1).map((x, index) => x - grid.xs[index]),
      heights: grid.ys.slice(1).map((y, index) => grid.ys[index] - y),
      rows,
      color: grid.color,
      spaceBefore: 6,
    };
    blocks.push(block);
    bottoms.set(block, grid.ys.at(-1)!);
  }
  const contentWidth = page.width - margins.left - margins.right;
  let previousBottom = page.height - margins.top;

  const spaceFrom = (top: number) => Math.max(0, previousBottom - top);

  let index = 0;
  while (index < lines.length) {
    const line = lines[index];

    const table = tables.get(index);
    if (table) {
      const top = line.y + line.size;
      const last = lines[table.end - 1];
      // Cells keep the colour behind them; their text then needs no highlight of its own.
      const shades = table.rows.map((row) => {
        const baseline = row.flat().find((piece) => piece.text.trim());
        return row.map((cell, column) => {
          const word = cell.find((piece) => piece.text.trim());
          if (word) return word.background;
          if (!baseline) return pageShade;
          const left = table.columns[column];
          return shadeAt(page, left + 2, baseline.y + baseline.size * 0.3) ?? pageShade;
        });
      });
      blocks.push({
        kind: "table",
        top,
        spaceBefore: spaceFrom(top),
        rows: table.rows.map((row, rowIndex) =>
          row.map((cell) =>
            lineRuns(cell).map((run) =>
              run.background === shades[rowIndex][row.indexOf(cell)]
                ? { ...run, background: undefined }
                : run,
            ),
          ),
        ),
        widths: table.widths,
        ...(shades.some((row) => row.some(Boolean)) ? { shades } : {}),
      });
      previousBottom = last.y - last.size * 0.3;
      bottoms.set(blocks.at(-1)!, previousBottom);
      index = table.end;
      continue;
    }

    // Paragraphs: following lines join while the spacing and size stay the same.
    const paragraphLines = [line];
    let next = index + 1;
    while (next < lines.length) {
      const last = paragraphLines.at(-1)!;
      const candidate = lines[next];
      const gap = last.y - candidate.y;
      const lineHeight = Math.max(last.size, candidate.size);
      const sameSize = Math.abs(last.size - candidate.size) < 1;
      const candidateText = runsText(lineRuns(candidate.pieces));
      const startsItem =
        isBulletPiece(candidate.pieces.find((piece) => piece.text.trim())) ||
        BULLET.test(candidateText) ||
        NUMBERED.test(candidateText);
      const continues =
        sameSize &&
        gap < lineHeight * 1.65 &&
        !startsItem &&
        !tableLines.has(next) &&
        // A short previous line usually ends its paragraph.
        last.right > page.width - margins.right - contentWidth * 0.18;
      if (!continues) break;
      paragraphLines.push(candidate);
      next += 1;
    }

    // A bullet drawn as its own glyph (often in a symbol font) is dropped; the list shows it.
    const firstPiece = paragraphLines[0].pieces.find((piece) => piece.text.trim());
    const glyphBullet = isBulletPiece(firstPiece);
    if (glyphBullet) {
      paragraphLines[0] = {
        ...paragraphLines[0],
        pieces: paragraphLines[0].pieces.filter((piece) => piece !== firstPiece),
      };
    }

    const runs: Run[] = [];
    paragraphLines.forEach((paragraphLine, lineIndex) => {
      const lineRunList = lineRuns(paragraphLine.pieces);
      if (lineIndex > 0) {
        const last = runs.at(-1);
        if (last && /-$/.test(last.text) && /^[a-z]/.test(lineRunList[0]?.text ?? "")) {
          last.text = last.text.slice(0, -1);
        } else if (last && !/\s$/.test(last.text)) {
          last.text += " ";
        }
      }
      appendRuns(runs, lineRunList);
    });
    while (runs.length && !runs[0].text.trim()) runs.shift();
    if (runs.length) runs[0].text = runs[0].text.replace(/^\s+/, "");

    let text = runsText(runs);
    const size = mode(paragraphLines.map((item) => item.size));
    const allBold = runs.length > 0 && runs.every((run) => run.bold || !run.text.trim());
    // Headings come first: "1. Summary" in large type is a heading, not a list item.
    const heading = glyphBullet ? 0 : headingFor(size, allBold, bodySize, text.length < 140);
    let list: "bullet" | "number" | null = null;
    if (!heading) {
      if (glyphBullet) {
        list = "bullet";
      } else if (BULLET.test(text) && runs.length) {
        list = "bullet";
        runs[0].text = runs[0].text.replace(BULLET, "");
        if (!runs[0].text) runs.shift();
        text = runsText(runs);
      } else if (NUMBERED.test(text)) {
        list = "number";
      }
    }
    const align =
      paragraphLines.length > 2 &&
      paragraphLines.slice(0, -1).every((item) => item.right > page.width - margins.right - 8)
        ? "justify"
        : paragraphLines.length > 1 &&
            alignmentOf(paragraphLines.at(-1)!, page, margins) === "center" &&
            paragraphLines.every((item) => {
              const leftGap = item.x - margins.left;
              const rightGap = page.width - margins.right - item.right;
              return Math.abs(leftGap - rightGap) < Math.max(12, contentWidth * 0.04);
            })
          ? "center"
          : alignmentOf(line, page, margins);
    const top = line.y + line.size;
    // Line spacing from the distance between baselines.
    let spacing: number | undefined;
    if (paragraphLines.length > 1 && size > 0) {
      const gaps = paragraphLines
        .slice(1)
        .map((item, lineIndex) => paragraphLines[lineIndex].y - item.y);
      const ratio = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length / size;
      if (Number.isFinite(ratio)) spacing = Math.min(3, Math.max(0.9, ratio));
    }
    // A box behind the whole paragraph, wider than its text, shades the paragraph; a colour only
    // behind the words (a highlight) stays with them.
    const words = paragraphLines
      .flatMap((item) => item.pieces)
      .filter((piece) => piece.text.trim());
    const backgrounds = new Set(words.map((piece) => piece.background));
    let shade: string | undefined;
    if (backgrounds.size === 1 && words[0]?.background) {
      const box = fillAt(page, words[0].x + 1, words[0].y + words[0].size * 0.3);
      const right = Math.max(...paragraphLines.map((item) => item.right));
      shade =
        !box ||
        box.x + box.width > right + size * 1.5 ||
        box.x < line.x - size * 1.5 ||
        words[0].background === pageShade
          ? words[0].background
          : undefined;
    }
    blocks.push({
      kind: "paragraph",
      top,
      runs: runs.map((run) => ({
        ...run,
        text: run.text.replace(/\s+/g, " "),
        background: run.background === shade ? undefined : run.background,
      })),
      align,
      indent: align === "left" ? Math.max(0, line.x - margins.left) : 0,
      spaceBefore: spaceFrom(top),
      heading,
      list,
      ...(list
        ? { textStart: listTextStart(paragraphLines[0], list, glyphBullet) - margins.left }
        : {}),
      ...(spacing ? { lineHeight: spacing } : {}),
      ...(shade ? { shade } : {}),
    });
    previousBottom = paragraphLines.at(-1)!.y - size * 0.3;
    bottoms.set(blocks.at(-1)!, previousBottom);
    index = next;
  }

  // Pictures go between the text blocks at their height on the page; pictures side by side
  // stay side by side.
  const rows: PageImage[][] = [];
  const flowing = page.images.filter((image) => !placedImages.has(image));
  for (const image of flowing.sort((a, b) => b.y + b.height - (a.y + a.height))) {
    const row = rows.find((candidate) => {
      const other = candidate[0];
      const overlap =
        Math.min(image.y + image.height, other.y + other.height) - Math.max(image.y, other.y);
      return overlap > Math.min(image.height, other.height) * 0.5;
    });
    if (row) row.push(image);
    else rows.push([image]);
  }
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    const image = row[0];
    if (row.length > 1) {
      const top = Math.max(...row.map((item) => item.y + item.height));
      blocks.push({ kind: "image", top, image, align: "left", spaceBefore: 6, row });
      bottoms.set(blocks.at(-1)!, Math.min(...row.map((item) => item.y)));
      continue;
    }
    const top = image.y + image.height;
    const center = image.x + image.width / 2;
    const contentCenter = margins.left + contentWidth / 2;
    const align: Align =
      Math.abs(center - contentCenter) < contentWidth * 0.12
        ? "center"
        : center > contentCenter
          ? "right"
          : "left";
    blocks.push({ kind: "image", top, image, align, spaceBefore: 6 });
    bottoms.set(blocks.at(-1)!, image.y);
  }
  blocks.sort((a, b) => b.top - a.top);
  // The space under a picture or table is measured from its own lower edge.
  blocks.forEach((block, position) => {
    const previous = blocks[position - 1];
    if (
      previous &&
      [previous.kind, block.kind].some((kind) => kind === "grid" || kind === "image")
    ) {
      block.spaceBefore = Math.max(0, (bottoms.get(previous) ?? block.top) - block.top);
    }
  });
  return blocks;
}

const isWhite = (color: string) => {
  const value = Number.parseInt(color.slice(1), 16);
  return ((value >> 16) & 255) > 245 && ((value >> 8) & 255) > 245 && (value & 255) > 245;
};

/** The colour filling (almost) the whole page, if any: the page's background. */
export function pageBackground(page: PageContent): string | undefined {
  const area = page.width * page.height;
  let background: string | undefined;
  for (const fill of page.fills ?? []) {
    if (fill.width * fill.height >= area * 0.9) background = fill.color;
  }
  return background && !isWhite(background) ? background : undefined;
}

/**
 * The colour of the topmost box (smaller than the page) under a point, unless it is white or
 * the page background. Paragraphs inside such a box get it as shading.
 */
export function shadeAt(page: PageContent, x: number, y: number): string | undefined {
  const fill = fillAt(page, x, y);
  return fill && !isWhite(fill.color) && fill.color !== pageBackground(page)
    ? fill.color
    : undefined;
}

/** The topmost box (smaller than the page) under a point. */
export function fillAt(page: PageContent, x: number, y: number): PageFill | undefined {
  const area = page.width * page.height;
  const fills = page.fills ?? [];
  for (let index = fills.length - 1; index >= 0; index -= 1) {
    const fill = fills[index];
    if (fill.width * fill.height >= area * 0.9) continue;
    if (x >= fill.x && x <= fill.x + fill.width && y >= fill.y && y <= fill.y + fill.height) {
      return fill;
    }
  }
  return undefined;
}

/**
 * One page colour for the whole document (Word has a single page colour): the background that
 * at least half of the pages share.
 */
export function documentBackground(pages: PageContent[]): string | undefined {
  const counts = new Map<string, number>();
  for (const page of pages) {
    const color = pageBackground(page);
    if (color) counts.set(color, (counts.get(color) ?? 0) + 1);
  }
  for (const [color, count] of counts) {
    if (count * 2 >= pages.length) return color;
  }
  return undefined;
}

/** The body text size of the document: the size most characters use. */
export function bodyTextSize(pages: PageContent[]): number {
  const counts = new Map<number, number>();
  for (const page of pages) {
    for (const piece of page.pieces) {
      const key = Math.round(piece.size * 2) / 2;
      counts.set(key, (counts.get(key) ?? 0) + piece.text.length);
    }
  }
  let best = 11;
  let bestCount = -1;
  for (const [size, count] of counts) {
    if (count > bestCount) [best, bestCount] = [size, count];
  }
  return best;
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (character) =>
    character === "&"
      ? "&amp;"
      : character === "<"
        ? "&lt;"
        : character === ">"
          ? "&gt;"
          : "&quot;",
  );

const pt = (value: number) => `${Math.round(value * 10) / 10}pt`;

function runHtml(run: Run, base: { size: number; font: string; shaded?: boolean }) {
  if (!run.text) return "";
  // Spaces carry no visible style; keeping them plain avoids stray symbol-font spans.
  if (!run.text.trim()) return " ";
  let style = "";
  if (run.font !== base.font) style += `font-family:'${run.font.replace(/'/g, "")}';`;
  // Raised and lowered text is made smaller by Word itself.
  if (Math.abs(run.size - base.size) >= 0.5 && !run.script) {
    style += `font-size:${pt(run.size)};`;
  }
  // On a coloured background Word and LibreOffice turn "automatic" black text white.
  if (run.color && (run.color !== "#000000" || run.background || base.shaded)) {
    style += `color:${run.color};`;
  }
  if (run.background) style += `background-color:${run.background};`;
  // Spaces around the words stay outside underlines, as in the PDF.
  const [, lead, core, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(run.text) ?? ["", "", run.text, ""];
  let html = escapeHtml(core);
  if (run.bold) html = `<b>${html}</b>`;
  if (run.italic) html = `<i>${html}</i>`;
  if (run.underline) html = `<u>${html}</u>`;
  if (run.strike) html = `<s>${html}</s>`;
  if (run.script) html = run.script === "super" ? `<sup>${html}</sup>` : `<sub>${html}</sub>`;
  html = `${escapeHtml(lead)}${html}${escapeHtml(trail)}`;
  return style ? `<span style="${style}">${html}</span>` : html;
}

/** A table drawn with lines, with its merged cells, pictures and colours. */
function gridHtml(
  block: Extract<Block, { kind: "grid" }>,
  base: { size: number; font: string },
  { space, maxWidth }: { space: string; maxWidth: number },
): string {
  const px = (value: number) => Math.round(value * (96 / 72));
  const total = block.widths.reduce((sum, width) => sum + width, 0);
  // A little wider than the text is usual; much wider would leave the page.
  const fit = Math.min(1, (maxWidth + 12) / total);
  const border = `0.5pt solid ${isWhite(block.color) ? "#bfbfbf" : block.color}`;
  const cellHtml = (cell: WordCell) => {
    const width = cell.width * fit;
    const texts = cell.paragraphs.map(({ runs, align }) => {
      const style = `margin:0pt${align === "left" ? "" : `;text-align:${align}`}`;
      const shaded = Boolean(cell.shade);
      return `<p style="${style}">${runs.map((run) => runHtml(run, { ...base, shaded })).join("")}</p>`;
    });
    const images = cell.images.map((image) => {
      const scale = Math.min(1, Math.max(10, width - 8) / image.width);
      const [w, h] = [image.width * scale, image.height * scale];
      return `<p style="margin:0pt"><img src="${image.src}" width="${px(w)}" height="${px(h)}" style="width:${pt(w)};height:${pt(h)}"></p>`;
    });
    const spans = `${cell.colSpan > 1 ? ` colspan="${cell.colSpan}"` : ""}${cell.rowSpan > 1 ? ` rowspan="${cell.rowSpan}"` : ""}`;
    const style = `border:${border};padding:1pt 4pt;vertical-align:${cell.middle ? "middle" : "top"};width:${pt(width)}${cell.shade ? `;background-color:${cell.shade}` : ""}`;
    const empty = `<p style="margin:0pt;font-size:${pt(base.size)}">&nbsp;</p>`;
    return `<td${spans} width="${px(width)}" style="${style}">${[...images, ...texts].join("") || empty}</td>`;
  };
  const columns = block.widths.map((width) => `<col width="${px(width * fit)}">`).join("");
  const rows = block.rows
    .map((cells, index) => {
      // Rows higher than their text keep their height; others grow with it.
      const height = block.heights[index] * fit;
      return `<tr${height > 22 ? ` height="${px(height)}"` : ""}>${cells.map(cellHtml).join("")}</tr>`;
    })
    .join("");
  const indent = block.indent > 8 && fit === 1 ? `;margin-left:${pt(block.indent)}` : "";
  return `<table border="1" cellspacing="0" cellpadding="2" width="${px(total * fit)}" style="${space}${indent};border-collapse:collapse;width:${pt(total * fit)}">${columns}${rows}</table>`;
}

/** Most used font of the document. */
export function mainFont(pages: PageContent[]): string {
  const counts = new Map<string, number>();
  for (const page of pages) {
    for (const piece of page.pieces) {
      counts.set(piece.font, (counts.get(piece.font) ?? 0) + piece.text.length);
    }
  }
  let best = "Calibri";
  let bestCount = -1;
  for (const [font, count] of counts) {
    if (count > bestCount) [best, bestCount] = [font, count];
  }
  return best;
}

interface RunningEdge {
  line: Line;
  /** The line holds the page number. */
  pageNumber: boolean;
}

/**
 * Find a running header and footer: the same line at the top (or bottom) of most pages, numbers
 * aside. Returns the pages without them.
 */
export function runningEdges(pages: PageContent[]): {
  pages: PageContent[];
  header?: RunningEdge;
  footer?: RunningEdge;
} {
  if (pages.length < 2) return { pages };
  const body = bodyTextSize(pages);
  const key = (line: Line) =>
    line.pieces
      .map((piece) => piece.text)
      .join("")
      .replace(/\s+/g, " ")
      .replace(/\d+/g, "#")
      .trim();
  const linesOf = pages.map((page) => groupStyledLines(page.pieces));
  const find = (top: boolean) => {
    const found = linesOf.map((lines, index) => {
      const page = pages[index];
      const line = top ? lines[0] : lines.at(-1);
      if (!line) return undefined;
      // Only lines in the outer eighth of the page, in body text size or smaller (not titles).
      const inEdge = top ? line.y > page.height * 0.875 : line.y < page.height * 0.125;
      return inEdge && line.size <= body * 1.15 && key(line) ? line : undefined;
    });
    const counts = new Map<string, number>();
    for (const line of found) if (line) counts.set(key(line), (counts.get(key(line)) ?? 0) + 1);
    const [best, count] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
    if (count < Math.max(2, pages.length * 0.6)) return undefined;
    const lines = found.map((line) => (line && key(line) === best ? line : undefined));
    const texts = new Set(
      lines.filter(Boolean).map((line) => line!.pieces.map((piece) => piece.text).join("")),
    );
    const sample = lines.find(Boolean)!;
    return { lines, edge: { line: sample, pageNumber: best.includes("#") && texts.size > 1 } };
  };
  const header = find(true);
  const footer = find(false);
  const drop = new Set<StyledPiece>(
    [...(header?.lines ?? []), ...(footer?.lines ?? [])].flatMap((line) => line?.pieces ?? []),
  );
  return {
    pages: drop.size
      ? pages.map((page) => ({
          ...page,
          pieces: page.pieces.filter((piece) => !drop.has(piece)),
        }))
      : pages,
    header: header?.edge,
    footer: footer?.edge,
  };
}

/** The whole document as HTML for LibreOffice's Writer import. */
export function buildWordHtml(allPages: PageContent[], title: string): string {
  const background = documentBackground(allPages);
  const margins = estimateMargins(allPages);
  const body = bodyTextSize(allPages);
  const font = mainFont(allPages);
  const first = allPages[0] ?? { width: 595.28, height: 841.89 };
  const base = { size: body, font };
  const parts: string[] = [];
  // Running headers and footers become the document's own, instead of text in the flow.
  const { pages, header, footer } = runningEdges(allPages);
  const edgeHtml = (edge: RunningEdge | undefined, title: string) => {
    if (!edge) return "";
    const page = allPages[0];
    const align = alignmentOf(edge.line, page, margins);
    let runs = lineRuns(edge.line.pieces)
      .map((run) => runHtml(run, base))
      .join("");
    if (edge.pageNumber) {
      runs = runs.replace(
        /\d+/,
        (number) => `<sdfield type=PAGE subtype=RANDOM format=PAGE>${number}</sdfield>`,
      );
    }
    const style = `margin-top:0pt;margin-bottom:0pt${align !== "left" ? `;text-align:${align}` : ""}`;
    return `<div title="${title}"><p style="${style}">${runs}</p></div>`;
  };
  parts.push(edgeHtml(header, "header"));

  // A page that ends well above its bottom margin was ended on purpose (a page break, a new
  // chapter, a slide): the next page starts on a new page. A full page just flows on, so a
  // slightly longer page in Word does not leave a nearly empty page behind.
  const endsEarly = (page: PageContent) => {
    const bottoms = [
      ...page.pieces
        .filter((piece) => piece.text.trim())
        .map((piece) => piece.y - piece.size * 0.3),
      ...page.images.map((image) => image.y),
    ];
    if (bottoms.length === 0) return true;
    return Math.min(...bottoms) > margins.bottom + page.height * 0.2;
  };

  pages.forEach((page, pageIndex) => {
    const blocks = buildBlocks(page, margins, body, background);
    const newPage = pageIndex > 0 && endsEarly(pages[pageIndex - 1]);
    // Open lists, outermost first, with the indent of their items.
    const openLists: Array<{ tag: "ul" | "ol"; indent: number; textStart: number }> = [];
    const closeList = () => {
      while (openLists.length) parts.push(`</${openLists.pop()!.tag}>`);
    };
    blocks.forEach((block, blockIndex) => {
      const breakBefore = newPage && blockIndex === 0 ? "page-break-before:always;" : "";
      const space = blockIndex === 0 ? 0 : Math.min(block.spaceBefore, 48);
      if (block.kind === "paragraph" && block.list) {
        const tag = block.list === "bullet" ? "ul" : "ol";
        // Items further left than the current list end it; items further right nest in it.
        while (openLists.length && openLists.at(-1)!.indent > block.indent + 6) {
          parts.push(`</${openLists.pop()!.tag}>`);
        }
        const current = openLists.at(-1);
        if (current && Math.abs(current.indent - block.indent) <= 6 && current.tag !== tag) {
          parts.push(`</${openLists.pop()!.tag}>`);
        }
        const open = openLists.at(-1);
        // LibreOffice gives every item the list's margins, so they go on the items instead.
        let itemSpace = 0;
        if (!open || block.indent > open.indent + 6) {
          // The text of the items starts where it did in the PDF; the bullet hangs before it.
          const textStart = Math.max(14, block.textStart ?? block.indent + 18);
          parts.push(
            `<${tag} style="margin-top:0pt;margin-bottom:0pt;margin-left:${pt(textStart - (open?.textStart ?? 0))}">`,
          );
          openLists.push({ tag, indent: block.indent, textStart });
          if (!open) itemSpace = space;
        }
        const runs = block.runs
          .map((run) => runHtml(run, { ...base, shaded: Boolean(block.shade) }))
          .join("");
        parts.push(
          `<li style="${breakBefore}margin-top:${pt(itemSpace)};margin-bottom:0pt${
            block.shade ? `;background-color:${block.shade}` : ""
          }">${block.list === "number" ? runs.replace(NUMBERED, "") : runs}</li>`,
        );
        return;
      }
      closeList();
      if (block.kind === "paragraph") {
        const tag = block.heading ? `h${block.heading}` : "p";
        const size = mode(block.runs.map((run) => run.size)) || body;
        const style = [
          breakBefore,
          `margin-top:${pt(space)}`,
          "margin-bottom:0pt",
          block.align !== "left" ? `text-align:${block.align}` : "",
          block.indent > 4 ? `margin-left:${pt(block.indent)}` : "",
          `font-size:${pt(size)}`,
          block.heading ? `font-family:'${block.runs[0]?.font ?? font}'` : "",
          block.heading && block.runs[0]?.color && block.runs[0].color !== "#000000"
            ? `color:${block.runs[0].color}`
            : "",
          block.heading && !block.runs.some((run) => run.bold) ? "font-weight:normal" : "",
          // Word's "single" spacing is about 1.15 times the font size.
          block.lineHeight && Math.abs(block.lineHeight - 1.15) > 0.1
            ? `line-height:${Math.round((block.lineHeight / 1.15) * 100)}%`
            : "",
          block.shade ? `background-color:${block.shade}` : "",
        ]
          .filter(Boolean)
          .join(";");
        const runs = block.runs
          .map((run) => runHtml(run, { size, font, shaded: Boolean(block.shade) }))
          .join("");
        parts.push(`<${tag} style="${style}">${runs || "&nbsp;"}</${tag}>`);
      } else if (block.kind === "table") {
        const columns = block.widths
          .map((width) => `<col width="${Math.round(width * (96 / 72))}">`)
          .join("");
        const cellStyle = "border:0.5pt solid #000000;padding:1pt 4pt;vertical-align:top";
        const rows = block.rows
          .map(
            (row, rowIndex) =>
              `<tr>${row
                .map(
                  (cell, column) =>
                    `<td style="${cellStyle};width:${pt(block.widths[column] ?? 60)}${
                      block.shades?.[rowIndex][column]
                        ? `;background-color:${block.shades[rowIndex][column]}`
                        : ""
                    }">${
                      cell
                        .map((run) =>
                          runHtml(run, {
                            ...base,
                            shaded: Boolean(block.shades?.[rowIndex][column]),
                          }),
                        )
                        .join("") || "&nbsp;"
                    }</td>`,
                )
                .join("")}</tr>`,
          )
          .join("");
        const width = block.widths.reduce((sum, value) => sum + value, 0);
        parts.push(
          `<table border="1" cellspacing="0" cellpadding="2" style="${breakBefore}margin-top:${pt(space)};border-collapse:collapse;width:${pt(width)}">${columns}${rows}</table>`,
        );
      } else if (block.kind === "grid") {
        // LibreOffice has no space above a table, so the paragraph before it gets it.
        const before = parts.length - 1;
        if (/^<(p|h\d) /.test(parts[before] ?? "")) {
          parts[before] = parts[before].replace("margin-bottom:0pt", `margin-bottom:${pt(space)}`);
        }
        parts.push(
          gridHtml(block, base, {
            space: `${breakBefore}margin-top:${pt(space)}`,
            maxWidth: first.width - margins.left - margins.right,
          }),
        );
      } else {
        const { image } = block;
        // Pictures larger than the writing area are scaled down to fit it.
        const maxWidth = first.width - margins.left - margins.right;
        const maxHeight = first.height - margins.top - margins.bottom;
        const img = (item: PageImage, width: number, height: number) =>
          `<img src="${item.src}" width="${Math.round(width * (96 / 72))}" height="${Math.round(height * (96 / 72))}" style="width:${pt(width)};height:${pt(height)}">`;
        if (block.row) {
          // Side by side: a borderless table, each cell reaching to the next picture.
          const total = Math.max(...block.row.map((item) => item.x + item.width)) - margins.left;
          const fit = Math.min(1, maxWidth / Math.max(total, 1));
          const cells = block.row
            .map((item, index) => {
              const next = block.row![index + 1];
              const left = index === 0 ? margins.left : item.x;
              const width = ((next ? next.x : item.x + item.width) - left) * fit;
              const pad = Math.max(0, (item.x - left) * fit);
              return `<td style="border:none;padding:0 0 0 ${pt(pad)};vertical-align:middle;width:${pt(width)}">${img(item, item.width * fit, item.height * fit)}</td>`;
            })
            .join("");
          parts.push(
            `<table cellspacing="0" cellpadding="0" style="${breakBefore}margin-top:${pt(space)};border:none;border-collapse:collapse"><tr>${cells}</tr></table>`,
          );
          return;
        }
        const fit = Math.min(1, maxWidth / image.width, maxHeight / image.height);
        const width = image.width * fit;
        const height = image.height * fit;
        parts.push(
          `<p style="${breakBefore}margin-top:${pt(space)};margin-bottom:0pt;text-align:${block.align}"><img src="${image.src}" width="${Math.round(width * (96 / 72))}" height="${Math.round(height * (96 / 72))}" style="width:${pt(width)};height:${pt(height)}"></p>`,
        );
      }
    });
    closeList();
    if (blocks.length === 0 && pageIndex > 0) {
      parts.push(`<p style="page-break-before:always">&nbsp;</p>`);
    }
  });

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>
@page { size: ${pt(first.width)} ${pt(first.height)}; margin: ${pt(margins.top)} ${pt(margins.right)} ${pt(margins.bottom)} ${pt(margins.left)}; }
body { font-family: '${font}'; font-size: ${pt(body)}; line-height: 1.15; }
p, h1, h2, h3 { margin: 0; }
h1, h2, h3 { font-weight: bold; }
ul, ol { margin-bottom: 0; }
</style>
</head>
<body>
${parts.join("\n")}
${edgeHtml(footer, "footer")}
</body>
</html>
`;
}

/** A readable font name from a PDF font name such as "ABCDEF+TimesNewRomanPS-BoldMT". */
export function cleanFontName(
  raw: string | undefined,
  fallback: "serif" | "sans" | "mono",
): string {
  const fallbackFont =
    fallback === "serif" ? "Times New Roman" : fallback === "mono" ? "Courier New" : "Arial";
  if (!raw) return fallbackFont;
  let name = raw.replace(/^[A-Z]{6}\+/, "").replace(/^\//, "");
  // TeX's own fonts are on few computers, and some programs read their names as other letters.
  if (/^(CM|SF|EC)(BX|CSC|R|SL|TI|B|U)\w*\d/.test(name)) return "Times New Roman";
  if (/^(CM|SF|EC)(SS|LSS)\w*\d/.test(name)) return "Arial";
  if (/^(CM|SF|EC)(TT|LTT|ITT|SLTT)\w*\d/.test(name)) return "Courier New";
  // The free copies of Times, Helvetica and Courier that TeX and Ghostscript use.
  if (/^Nimbus ?Rom/i.test(name)) return "Times New Roman";
  if (/^Nimbus ?San/i.test(name)) return "Arial";
  if (/^Nimbus ?Mon/i.test(name)) return "Courier New";
  if (isMathFont(name)) return "Cambria Math";
  name = name.split(/[-,]/)[0];
  name = name
    .replace(/(PS)?MT$/, "")
    .replace(/PS$/, "")
    .replace(/Std$|Pro$|LT$/, "");
  const known: Record<string, string> = {
    TimesNewRoman: "Times New Roman",
    Times: "Times New Roman",
    "Times-Roman": "Times New Roman",
    Arial: "Arial",
    Helvetica: "Arial",
    CourierNew: "Courier New",
    Courier: "Courier New",
    Calibri: "Calibri",
    Cambria: "Cambria",
    Georgia: "Georgia",
    Verdana: "Verdana",
    Tahoma: "Tahoma",
    TrebuchetMS: "Trebuchet MS",
    Garamond: "Garamond",
    BookAntiqua: "Book Antiqua",
    SegoeUI: "Segoe UI",
    CenturyGothic: "Century Gothic",
    ArialNarrow: "Arial Narrow",
    // Open fonts LibreOffice uses in place of Office fonts, back to the names Word knows.
    Carlito: "Calibri",
    Caladea: "Cambria",
    LiberationSans: "Arial",
    LiberationSerif: "Times New Roman",
    LiberationMono: "Courier New",
    LiberationSansNarrow: "Arial Narrow",
    Arimo: "Arial",
    Tinos: "Times New Roman",
    Cousine: "Courier New",
    Gelasio: "Georgia",
    Aptos: "Aptos",
    ArialBlack: "Arial Black",
    ComicSansMS: "Comic Sans MS",
    LucidaSans: "Lucida Sans",
    PalatinoLinotype: "Palatino Linotype",
    FranklinGothic: "Franklin Gothic",
    GillSansMT: "Gill Sans MT",
    GillSans: "Gill Sans",
    HelveticaNeue: "Helvetica Neue",
  };
  if (known[name]) return known[name];
  // Split CamelCase names: "OpenSans" -> "Open Sans".
  const spaced = name.replace(/([a-z])([A-Z])/g, "$1 $2").trim();
  return /^[A-Za-z][A-Za-z0-9 ]{1,40}$/.test(spaced) ? spaced : fallbackFont;
}

export function isBoldName(name: string | undefined): boolean {
  return (
    !!name &&
    (/bold|black|heavy|semibold|demi|-medi(ital)?$/i.test(name) || /(^|\+)(CM|SF|EC)BX/.test(name))
  );
}

export function isItalicName(name: string | undefined): boolean {
  return (
    !!name &&
    (/italic|oblique|-it$|-ital/i.test(name) || /(^|\+)((CM|SF|EC)(TI|BXTI)|CMMI)/.test(name))
  );
}
