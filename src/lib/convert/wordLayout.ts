/**
 * Rebuild a PDF page as flowing, editable document content (paragraphs, headings, lists,
 * tables and pictures) and write it as HTML that LibreOffice turns into a Word document.
 * Pure functions: the pdf.js side is in pdfToWord.ts.
 */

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
}

/**
 * PDFs have no underlined or struck-through text: those lines are drawn as thin bars. Mark the
 * pieces that have such a bar just under their baseline (underline) or through their middle
 * (strikethrough). `rules` are thin horizontal bars and lines in the same units as the pieces.
 */
export function markDecorations(pieces: StyledPiece[], rules: PageFill[]) {
  if (rules.length === 0) return;
  for (const piece of pieces) {
    if (!piece.text.trim() || piece.width <= 0) continue;
    const size = piece.size;
    for (const rule of rules) {
      if (rule.height > Math.max(2.5, size * 0.15)) continue;
      const overlap =
        Math.min(piece.x + piece.width, rule.x + rule.width) - Math.max(piece.x, rule.x);
      if (overlap < piece.width * 0.6) continue;
      const offset = rule.y + rule.height / 2 - piece.y;
      if (offset >= -size * 0.4 && offset <= size * 0.05) piece.underline = true;
      else if (offset >= size * 0.15 && offset <= size * 0.45) piece.strike = true;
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
      /** Line spacing as a multiple of the font size, for paragraphs of several lines. */
      lineHeight?: number;
      /** Colour of a box drawn behind the paragraph (#rrggbb). */
      shade?: string;
    }
  | { kind: "table"; top: number; rows: Run[][][]; widths: number[]; spaceBefore: number }
  | { kind: "image"; top: number; image: PageImage; align: Align; spaceBefore: number };

const BULLET = /^\s*([•◦▪●‣·\-–*■□➢✓])\s*/;
const NUMBERED = /^\s*(\(?\d{1,3}[.)]|[a-z][.)])\s+/i;

/** Group pieces into lines (same baseline) ordered top to bottom. */
export function groupStyledLines(pieces: StyledPiece[]): Line[] {
  const sorted = pieces
    .filter((piece) => piece.text.length > 0)
    .sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Line[] = [];
  for (const piece of sorted) {
    const tolerance = Math.max(1, piece.size * 0.4);
    const line = lines.find(
      (candidate) =>
        Math.abs(candidate.y - piece.y) <= tolerance &&
        // A piece far to the side on the same baseline in a two-column page is not this line.
        piece.x <= candidate.right + piece.size * 6,
    );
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
  for (const line of lines) line.pieces.sort((a, b) => a.x - b.x);
  return lines.sort((a, b) => b.y - a.y);
}

const sameStyle = (a: Run, b: StyledPiece) =>
  a.font === b.font &&
  a.bold === b.bold &&
  a.italic === b.italic &&
  Boolean(a.underline) === Boolean(b.underline) &&
  Boolean(a.strike) === Boolean(b.strike) &&
  a.color === b.color &&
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
  const cells = lineCells(line);
  if (cells.length < 2 || cells.length > 10) return null;
  if (cells[0].length === 1 && isBulletPiece(cells[0][0])) return null;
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
    let end = index + 1;
    while (end < lines.length) {
      const candidate = rows[end];
      const aligned =
        candidate !== null &&
        candidate.length === cells.length &&
        candidate.every((cell, column) => Math.abs(cell[0].x - columns[column]) < 24) &&
        close(lines[end - 1], lines[end]);
      if (!aligned) break;
      end += 1;
    }
    if (end - index < 2) {
      index += 1;
      continue;
    }
    // Header rows above (and rows below) whose cells sit too close to split on their own.
    let start = index;
    const tableRows = rows.slice(index, end) as StyledPiece[][][];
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
    tables.set(start, { end, rows: tableRows, widths });
    index = end;
  }
  return tables;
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
      last.color === run.color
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
  const lefts: number[] = [];
  const rights: number[] = [];
  const tops: number[] = [];
  const bottoms: number[] = [];
  for (const page of pages) {
    for (const piece of page.pieces) {
      lefts.push(piece.x);
      rights.push(page.width - (piece.x + piece.width));
      tops.push(page.height - (piece.y + piece.size));
      bottoms.push(piece.y - piece.size * 0.3);
    }
    for (const image of page.images) {
      lefts.push(image.x);
      rights.push(page.width - image.x - image.width);
      tops.push(page.height - image.y - image.height);
      bottoms.push(image.y);
    }
  }
  const low = (values: number[], fallback: number) => {
    if (values.length === 0) return fallback;
    const sorted = [...values].sort((a, b) => a - b);
    // Ignore a few stray items (page numbers, footers) at the very edge.
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.02))];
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

/** Turn one page into blocks of flowing content, top to bottom. */
export function buildBlocks(page: PageContent, margins: Margins, bodySize: number): Block[] {
  const lines = groupStyledLines(page.pieces);
  const tables = findTables(lines);
  const tableLines = new Set<number>();
  for (const [start, table] of tables) {
    for (let line = start; line < table.end; line += 1) tableLines.add(line);
  }
  const blocks: Block[] = [];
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
      blocks.push({
        kind: "table",
        top,
        spaceBefore: spaceFrom(top),
        rows: table.rows.map((row) => row.map((cell) => lineRuns(cell))),
        widths: table.widths,
      });
      previousBottom = last.y - last.size * 0.3;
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
    const shade = shadeAt(page, line.x + 1, line.y + line.size * 0.3);
    blocks.push({
      kind: "paragraph",
      top,
      runs: runs.map((run) => ({ ...run, text: run.text.replace(/\s+/g, " ") })),
      align,
      indent: align === "left" ? Math.max(0, line.x - margins.left) : 0,
      spaceBefore: spaceFrom(top),
      heading,
      list,
      ...(spacing ? { lineHeight: spacing } : {}),
      ...(shade ? { shade } : {}),
    });
    previousBottom = paragraphLines.at(-1)!.y - size * 0.3;
    index = next;
  }

  // Pictures go between the text blocks at their height on the page.
  for (const image of page.images) {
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
  }
  return blocks.sort((a, b) => b.top - a.top);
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
  const area = page.width * page.height;
  const background = pageBackground(page);
  const fills = page.fills ?? [];
  for (let index = fills.length - 1; index >= 0; index -= 1) {
    const fill = fills[index];
    if (fill.width * fill.height >= area * 0.9) continue;
    if (x >= fill.x && x <= fill.x + fill.width && y >= fill.y && y <= fill.y + fill.height) {
      return isWhite(fill.color) || fill.color === background ? undefined : fill.color;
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

function runHtml(run: Run, base: { size: number; font: string }) {
  if (!run.text) return "";
  // Spaces carry no visible style; keeping them plain avoids stray symbol-font spans.
  if (!run.text.trim()) return " ";
  let style = "";
  if (run.font !== base.font) style += `font-family:'${run.font.replace(/'/g, "")}';`;
  if (Math.abs(run.size - base.size) >= 0.5) style += `font-size:${pt(run.size)};`;
  if (run.color && run.color !== "#000000") style += `color:${run.color};`;
  // Spaces around the words stay outside underlines, as in the PDF.
  const [, lead, core, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(run.text) ?? ["", "", run.text, ""];
  let html = escapeHtml(core);
  if (run.bold) html = `<b>${html}</b>`;
  if (run.italic) html = `<i>${html}</i>`;
  if (run.underline) html = `<u>${html}</u>`;
  if (run.strike) html = `<s>${html}</s>`;
  html = `${escapeHtml(lead)}${html}${escapeHtml(trail)}`;
  return style ? `<span style="${style}">${html}</span>` : html;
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

/** The whole document as HTML for LibreOffice's Writer import. */
export function buildWordHtml(pages: PageContent[], title: string): string {
  const margins = estimateMargins(pages);
  const body = bodyTextSize(pages);
  const font = mainFont(pages);
  const first = pages[0] ?? { width: 595.28, height: 841.89 };
  const base = { size: body, font };
  const parts: string[] = [];

  pages.forEach((page, pageIndex) => {
    const blocks = buildBlocks(page, margins, body);
    let openList: "ul" | "ol" | null = null;
    const closeList = () => {
      if (openList) parts.push(`</${openList}>`);
      openList = null;
    };
    blocks.forEach((block, blockIndex) => {
      const breakBefore = pageIndex > 0 && blockIndex === 0 ? "page-break-before:always;" : "";
      const space = blockIndex === 0 ? 0 : Math.min(block.spaceBefore, 48);
      if (block.kind === "paragraph" && block.list) {
        const tag = block.list === "bullet" ? "ul" : "ol";
        if (openList !== tag) {
          closeList();
          parts.push(`<${tag} style="margin-top:${pt(space)};${breakBefore}">`);
          openList = tag;
        }
        const runs = block.runs.map((run) => runHtml(run, base)).join("");
        parts.push(
          `<li style="margin:0">${block.list === "number" ? runs.replace(NUMBERED, "") : runs}</li>`,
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
          "margin-bottom:0",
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
        const runs = block.runs.map((run) => runHtml(run, { size, font })).join("");
        parts.push(`<${tag} style="${style}">${runs || "&nbsp;"}</${tag}>`);
      } else if (block.kind === "table") {
        const columns = block.widths
          .map((width) => `<col width="${Math.round(width * (96 / 72))}">`)
          .join("");
        const cellStyle = "border:0.5pt solid #000000;padding:1pt 4pt;vertical-align:top";
        const rows = block.rows
          .map(
            (row) =>
              `<tr>${row
                .map(
                  (cell, column) =>
                    `<td style="${cellStyle};width:${pt(block.widths[column] ?? 60)}">${
                      cell.map((run) => runHtml(run, base)).join("") || "&nbsp;"
                    }</td>`,
                )
                .join("")}</tr>`,
          )
          .join("");
        const width = block.widths.reduce((sum, value) => sum + value, 0);
        parts.push(
          `<table border="1" cellspacing="0" cellpadding="2" style="${breakBefore}margin-top:${pt(space)};border-collapse:collapse;width:${pt(width)}">${columns}${rows}</table>`,
        );
      } else {
        const { image } = block;
        // Pictures larger than the writing area are scaled down to fit it.
        const maxWidth = first.width - margins.left - margins.right;
        const maxHeight = first.height - margins.top - margins.bottom;
        const fit = Math.min(1, maxWidth / image.width, maxHeight / image.height);
        const width = image.width * fit;
        const height = image.height * fit;
        parts.push(
          `<p style="${breakBefore}margin-top:${pt(space)};margin-bottom:0;text-align:${block.align}"><img src="${image.src}" width="${Math.round(width * (96 / 72))}" height="${Math.round(height * (96 / 72))}" style="width:${pt(width)};height:${pt(height)}"></p>`,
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
  return !!name && /bold|black|heavy|semibold|demi/i.test(name);
}

export function isItalicName(name: string | undefined): boolean {
  return !!name && /italic|oblique|-it$|-ital/i.test(name);
}
