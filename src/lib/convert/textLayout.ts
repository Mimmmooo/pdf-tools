/**
 * Turn the positioned text of PDF pages into plain text, Markdown, HTML or table rows.
 * Pure functions, so they can be tested without pdf.js.
 */
import type { Grid } from "./ruledTables";

/** A run of text on a page, in PDF units with y measured from the bottom. */
export interface TextPiece {
  text: string;
  x: number;
  /** Baseline. */
  y: number;
  width: number;
  /** Font size. */
  size: number;
}

export interface TextLine {
  pieces: TextPiece[];
  y: number;
  size: number;
  x: number;
  /** A table drawn with lines: the text of its cells, row by row. */
  rows?: string[][];
}

/** Whether a narrow table cell broke a word that did not fit: "1,20" above "0". */
export function isBrokenWord(upper: string, lower: string): boolean {
  if (/\s/.test(upper) || /\s/.test(lower)) return false;
  return (
    (/[\d,.]$/.test(upper) && /^\d{1,3}$/.test(lower)) ||
    /^(\p{Ll}{1,2}|[\u0980-\u09ff]{1,2})$/u.test(lower)
  );
}

/** A table drawn with lines, as one line of the page. Merged cells have their text once. */
export function gridLine(grid: Grid<TextPiece>): TextLine {
  const rows = grid.ys.slice(1).map(() => grid.xs.slice(1).map(() => ""));
  for (const { row, column, pieces } of grid.cells) {
    const texts: string[] = [];
    for (const line of groupLines(pieces)) {
      const text = lineCells(line)
        .map((cell) => cell.text)
        .join(" ")
        .trim();
      const previous = texts.at(-1);
      if (previous && isBrokenWord(previous, text)) texts[texts.length - 1] += text;
      else texts.push(text);
    }
    rows[row][column] = joinLines(texts);
  }
  const used = rows.filter((row) => row.some(Boolean));
  return { pieces: [], y: grid.ys[0], size: 0, x: grid.xs[0], rows: used };
}

/**
 * How far from a line's baseline a piece may sit and still belong to it. The largest pieces make
 * the lines; smaller ones next to them (superscripts, subscripts, small print) may sit higher or
 * lower.
 */
export function baselineTolerance(pieceSize: number, lineSize: number): number {
  return Math.max(1, pieceSize * (pieceSize < lineSize * 0.8 ? 0.8 : 0.4));
}

/** Biggest text first, then top to bottom, left to right. */
export const byLineOrder = <T extends { size: number; y: number; x: number }>(a: T, b: T) =>
  Math.round(b.size * 2) - Math.round(a.size * 2) || b.y - a.y || a.x - b.x;

/** Group pieces into lines (same baseline, give or take) ordered top to bottom, left to right. */
export function groupLines(pieces: TextPiece[]): TextLine[] {
  const sorted = pieces.filter((piece) => piece.text.length > 0).sort(byLineOrder);
  const lines: TextLine[] = [];
  for (const piece of sorted) {
    let line: TextLine | undefined;
    let distance = Infinity;
    for (const candidate of lines) {
      const offset = Math.abs(candidate.y - piece.y);
      if (offset <= baselineTolerance(piece.size, candidate.size) && offset < distance) {
        line = candidate;
        distance = offset;
      }
    }
    if (line) {
      line.pieces.push(piece);
      line.size = Math.max(line.size, piece.size);
      line.x = Math.min(line.x, piece.x);
    } else {
      lines.push({ pieces: [piece], y: piece.y, size: piece.size, x: piece.x });
    }
  }
  for (const line of lines) {
    line.pieces.sort((a, b) => a.x - b.x);
    line.size = mainSize(line.pieces);
  }
  return lines.sort((a, b) => b.y - a.y);
}

/** The size of most of the text of a line: one big word does not make a heading. */
export function mainSize(pieces: Array<{ text: string; size: number }>): number {
  const weights = new Map<number, number>();
  for (const piece of pieces) {
    const key = Math.round(piece.size * 2) / 2;
    weights.set(key, (weights.get(key) ?? 0) + piece.text.trim().length);
  }
  let best = 0;
  let weight = -1;
  for (const [size, count] of weights) {
    if (count > weight || (count === weight && size > best)) {
      best = size;
      weight = count;
    }
  }
  return best || Math.max(0, ...pieces.map((piece) => piece.size));
}

/** Bullet characters, and symbol-font bullets that pdf.js gives as private-use characters. */
const BULLET_GLYPH = /^[•◦▪●‣·■□➢✓\-–*\uE000-\uF8FF]$/;
const BULLET = /^([•◦▪●‣·■□➢✓\-–*\uE000-\uF8FF])\s+/;
const NUMBERED = /^(\(?\d{1,3}[.)]|\(?[a-z][.)])\s+/i;

/** Pieces in reading order, with lone symbol-font bullets written as "•". */
const readable = (piece: TextPiece): string =>
  /^[\uE000-\uF8FF]$/.test(piece.text.trim()) ? "•" : piece.text;

/**
 * The cells of a line: groups of pieces separated by wide gaps. Many PDFs fill the space between
 * table cells with a single wide space, which counts as a gap too.
 */
export function lineCells(line: TextLine): Array<{ x: number; text: string }> {
  const cells: Array<{ x: number; text: string }> = [];
  let end = -Infinity;
  let split = false;
  let space = false;
  for (const piece of line.pieces) {
    if (!piece.text.trim()) {
      if (piece.width > piece.size * 0.9) split = true;
      space = true;
      continue;
    }
    const gap = piece.x - end;
    const cell = cells.at(-1);
    if (!cell || split || gap > Math.max(piece.size * 1.6, 12)) {
      cells.push({ x: piece.x, text: readable(piece) });
    } else {
      const spaced =
        (space || gap > Math.min(piece.size, line.size) * 0.15) &&
        !/\s$/.test(cell.text) &&
        !/^\s/.test(piece.text);
      cell.text += (spaced ? " " : "") + readable(piece);
    }
    end = piece.x + piece.width;
    split = false;
    space = false;
  }
  for (const cell of cells) cell.text = cell.text.replace(/\s+/g, " ").trim();
  return cells.filter((cell) => cell.text);
}

/** The text of a line, with a space wherever pieces are apart and a tab between cells. */
export function lineText(line: TextLine): string {
  if (line.rows) return line.rows.map((row) => row.join("\t")).join("\n");
  const cells = lineCells(line);
  return cells
    .map((cell, index) =>
      index === 0 ? cell.text : `${isMarker(cells[index - 1].text) ? " " : "\t"}${cell.text}`,
    )
    .join("");
}

/** A bullet, or the number or letter of a list item, on its own. */
const isMarker = (text: string) =>
  BULLET_GLYPH.test(text) || /^\(?(\d{1,3}|[a-z])[.)]$/i.test(text);

/** Body text size of a document: the size of most of its text. */
export function bodySize(pages: TextLine[][]): number {
  return mainSize(pages.flat().flatMap((line) => line.pieces));
}

/** Heading level for a paragraph, or 0 for body text. */
export function headingLevel(size: number, body: number): number {
  if (body <= 0) return 0;
  const ratio = size / body;
  if (ratio >= 1.6) return 1;
  if (ratio >= 1.3) return 2;
  if (ratio >= 1.12) return 3;
  return 0;
}

/** Joins the lines of a paragraph, mending words split by a hyphen at the end of a line. */
const joinLines = (texts: string[]) =>
  texts
    .join(" ")
    .replace(/(\w)- (\w)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();

export interface ListItem {
  text: string;
  /** Nesting depth, from 0. */
  depth: number;
  /** The number or letter of a numbered item, as written ("1.", "a)"). */
  marker?: string;
}

/** What a page's text is made of, in reading order. */
export type LayoutBlock =
  | { kind: "heading"; level: number; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; ordered: boolean; items: ListItem[] }
  | { kind: "table"; rows: string[][] };

/** Lines that repeat at the top or bottom of most pages: running headers, footers, page numbers. */
function repeatedEdges(pages: TextLine[][]): Set<string> {
  const repeated = new Set<string>();
  if (pages.length < 2) return repeated;
  const key = (line: TextLine) => lineText(line).replace(/\d+/g, "#").trim();
  const counts = new Map<string, number>();
  for (const lines of pages) {
    const edges = new Set([lines.slice(0, 2), lines.slice(-2)].flat().map(key));
    for (const edge of edges) counts.set(edge, (counts.get(edge) ?? 0) + 1);
  }
  for (const [text, count] of counts) {
    if (text && count >= Math.max(2, pages.length * 0.6)) repeated.add(text);
  }
  return repeated;
}

/** Bangla letters need more room above and below, so its lines are further apart. */
const BANGLA = /[\u0980-\u09ff]/;

/** Split one page into headings, paragraphs, lists and tables. */
export function pageBlocks(lines: TextLine[], body: number): LayoutBlock[] {
  const blocks: LayoutBlock[] = [];
  const cells = lines.map(lineCells);
  const close = (upper: TextLine, lower: TextLine) =>
    upper.y - lower.y <=
    Math.max(upper.size, lower.size) * (BANGLA.test(lineText(upper)) ? 2 : 1.6);
  // A line that ends well before the right edge of the text ends its paragraph.
  const rightOf = (line: TextLine) =>
    Math.max(...line.pieces.map((piece) => piece.x + piece.width));
  const texts = lines.filter((line) => !line.rows);
  const left = Math.min(...texts.map((line) => line.x));
  const right = Math.max(...texts.map(rightOf));
  const endsShort = (line: TextLine) => rightOf(line) < right - Math.max(36, (right - left) * 0.15);
  const aligned = (x: number, columns: number[]) =>
    columns.findIndex((column) => Math.abs(column - x) < 12);
  let paragraph: { lines: TextLine[]; texts: string[] } | null = null;
  const listLeft = new Map<LayoutBlock, number>();

  const flush = () => {
    if (!paragraph) return;
    const text = joinLines(paragraph.texts);
    const level = text.length < 160 ? headingLevel(paragraph.lines[0].size, body) : 0;
    if (text) blocks.push(level ? { kind: "heading", level, text } : { kind: "paragraph", text });
    paragraph = null;
  };

  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (line.rows) {
      flush();
      blocks.push({ kind: "table", rows: line.rows });
      index += 1;
      continue;
    }
    const row = cells[index];
    const text = row.map((cell) => cell.text).join(" ");

    // A table: at least two lines whose cells start at the same columns.
    const next = cells[index + 1];
    if (
      row.length >= 2 &&
      !isMarker(row[0].text) &&
      next &&
      next.length >= 2 &&
      close(line, lines[index + 1]) &&
      next.every(
        (cell) =>
          aligned(
            cell.x,
            row.map((first) => first.x),
          ) >= 0,
      )
    ) {
      flush();
      const columns = row.map((cell) => cell.x);
      const rows: string[][] = [];
      let end = index;
      while (end < lines.length) {
        const candidate = cells[end];
        if (end > index && !close(lines[end - 1], lines[end])) break;
        const slots = candidate.map((cell) => aligned(cell.x, columns));
        if (slots.some((slot) => slot < 0)) break;
        if (candidate.length === 1 && slots[0] > 0 && rows.length) {
          // A cell's text wrapping onto the next line.
          const last = rows.at(-1)!;
          last[slots[0]] = `${last[slots[0]]} ${candidate[0].text}`.trim();
        } else if (candidate.length >= 2) {
          const cellsOfRow = columns.map(() => "");
          candidate.forEach((cell, position) => (cellsOfRow[slots[position]] = cell.text));
          rows.push(cellsOfRow);
        } else {
          break;
        }
        end += 1;
      }
      blocks.push({ kind: "table", rows });
      index = end;
      continue;
    }

    // A list item, and the lines of its text that wrap below it.
    const bullet =
      BULLET.exec(text) ?? (BULLET_GLYPH.test(row[0]?.text ?? "") ? [row[0].text] : null);
    const numbered = bullet ? null : NUMBERED.exec(text);
    const heading = headingLevel(line.size, body) > 0;
    if ((bullet || numbered) && !heading) {
      flush();
      const ordered = Boolean(numbered);
      let list = blocks.at(-1);
      const previous = lines[index - 1];
      if (
        !list ||
        list.kind !== "list" ||
        list.ordered !== ordered ||
        !previous ||
        previous.y - line.y > line.size * 3
      ) {
        list = { kind: "list", ordered, items: [] };
        blocks.push(list);
      }
      const marker = (bullet ?? numbered)![0];
      const itemTexts = [text.slice(marker.length).trim()];
      // Where the item's text starts: wrapped lines line up with it.
      const textStart =
        line.pieces.find((piece) => piece.text.trim() && piece.x > line.x + 1)?.x ??
        line.x + line.size;
      let end = index + 1;
      while (
        end < lines.length &&
        close(lines[end - 1], lines[end]) &&
        Math.abs(lines[end].x - textStart) < 8 &&
        cells[end].length === 1 &&
        !BULLET.test(cells[end][0].text) &&
        !NUMBERED.test(cells[end][0].text)
      ) {
        itemTexts.push(cells[end][0].text);
        end += 1;
      }
      if (!listLeft.has(list)) listLeft.set(list, line.x);
      list.items.push({
        text: joinLines(itemTexts),
        depth: Math.max(0, Math.round((line.x - listLeft.get(list)!) / 14)),
        marker: numbered ? numbered[1] : undefined,
      });
      index = end;
      continue;
    }

    // Ordinary text: a new paragraph after a larger gap or a change of size.
    const previous = paragraph?.lines.at(-1);
    if (
      !paragraph ||
      !previous ||
      !close(previous, line) ||
      endsShort(previous) ||
      Math.abs(previous.size - line.size) > 1
    ) {
      flush();
      paragraph = { lines: [], texts: [] };
    }
    paragraph.lines.push(line);
    paragraph.texts.push(text);
    index += 1;
  }
  flush();
  return blocks;
}

/** Every page's blocks, without running headers and footers. */
export function documentBlocks(pages: TextLine[][]): LayoutBlock[][] {
  const body = bodySize(pages);
  const repeated = repeatedEdges(pages);
  return pages.map((lines) => {
    const kept = lines.filter(
      (line, index) =>
        line.rows ||
        !(
          (index < 2 || index >= lines.length - 2) &&
          repeated.has(lineText(line).replace(/\d+/g, "#").trim())
        ),
    );
    return pageBlocks(kept, body);
  });
}

export interface TextBlock {
  text: string;
  /** Heading level 1 to 3, or 0 for body text. */
  level: number;
  /** Starts on a new page. */
  newPage?: boolean;
  /** A table instead of text. */
  rows?: string[][];
}

/** Headings and paragraphs in reading order, for the basic PDF to Word conversion. */
export function toBlocks(pages: TextLine[][]): TextBlock[] {
  return documentBlocks(pages).flatMap((blocks, pageIndex) => {
    const result: TextBlock[] = blocks.flatMap((block): TextBlock[] => {
      switch (block.kind) {
        case "heading":
          return [{ text: block.text, level: block.level }];
        case "paragraph":
          return [{ text: block.text, level: 0 }];
        case "list":
          return block.items.map((item) => ({
            text: `${"    ".repeat(item.depth)}${item.marker ?? "•"} ${item.text}`,
            level: 0,
          }));
        case "table":
          return [
            {
              text: block.rows.map((row) => row.join("\t")).join("\n"),
              level: 0,
              rows: block.rows,
            },
          ];
      }
    });
    if (pageIndex > 0 && result.length > 0) result[0].newPage = true;
    return result;
  });
}

export function toPlainText(pages: TextLine[][]): string {
  return pages
    .map((lines) => lines.map(lineText).join("\n"))
    .join("\n\n\f\n\n")
    .replace(/\n{4,}/g, "\n\n\n");
}

const escapeMarkdown = (text: string) => text.replace(/([\\`*_#[\]|<>])/g, "\\$1");

export function toMarkdown(pages: TextLine[][]): string {
  const parts: string[] = [];
  for (const blocks of documentBlocks(pages)) {
    if (blocks.length === 0) continue;
    if (parts.length) parts.push("---");
    for (const block of blocks) {
      switch (block.kind) {
        case "heading":
          parts.push(`${"#".repeat(block.level)} ${escapeMarkdown(block.text)}`);
          break;
        case "paragraph":
          parts.push(escapeMarkdown(block.text).replace(/^(\d+)\. /, "$1\\. "));
          break;
        case "list":
          parts.push(
            block.items
              .map(
                (item, position) =>
                  `${"  ".repeat(item.depth)}${block.ordered ? `${position + 1}.` : "-"} ${escapeMarkdown(item.text)}`,
              )
              .join("\n"),
          );
          break;
        case "table": {
          const width = Math.max(...block.rows.map((row) => row.length));
          const line = (row: string[]) =>
            `| ${Array.from({ length: width }, (_, column) => escapeMarkdown(row[column] ?? "")).join(" | ")} |`;
          parts.push(
            [
              line(block.rows[0]),
              `|${" --- |".repeat(width)}`,
              ...block.rows.slice(1).map(line),
            ].join("\n"),
          );
          break;
        }
      }
    }
  }
  return `${parts.join("\n\n")}\n`;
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

function listHtml(block: Extract<LayoutBlock, { kind: "list" }>): string {
  const tag = block.ordered ? "ol" : "ul";
  let html = "";
  let depth = -1;
  for (const item of block.items) {
    const target = Math.min(item.depth, depth + 1);
    if (target > depth) {
      html += `<${tag}>`.repeat(target - depth);
    } else {
      html += "</li>";
      html += `</${tag}></li>`.repeat(depth - target);
    }
    depth = target;
    html += `<li>${escapeHtml(item.text)}`;
  }
  html += "</li>";
  html += `</${tag}></li>`.repeat(depth);
  return `${html}</${tag}>`;
}

export function toHtml(pages: TextLine[][], title: string): string {
  const sections = documentBlocks(pages)
    .filter((blocks) => blocks.length > 0)
    .map((blocks, index) => {
      const parts = blocks.map((block) => {
        switch (block.kind) {
          case "heading":
            return `<h${block.level}>${escapeHtml(block.text)}</h${block.level}>`;
          case "paragraph":
            return `<p>${escapeHtml(block.text)}</p>`;
          case "list":
            return listHtml(block);
          case "table": {
            const [header, ...rest] = block.rows;
            const row = (cells: string[], tag: string) =>
              `<tr>${cells.map((cell) => `<${tag}>${escapeHtml(cell)}</${tag}>`).join("")}</tr>`;
            return `<table>\n<thead>${row(header, "th")}</thead>\n<tbody>\n${rest
              .map((cells) => row(cells, "td"))
              .join("\n")}\n</tbody>\n</table>`;
          }
        }
      });
      return `<section class="page" aria-label="Page ${index + 1}">\n${parts.join("\n")}\n</section>`;
    });
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>
body { max-width: 46rem; margin: 2rem auto; padding: 0 1rem; font: 16px/1.6 system-ui, sans-serif; color: #1e293b; }
section.page + section.page { border-top: 1px solid #e2e8f0; margin-top: 2rem; padding-top: 2rem; }
table { border-collapse: collapse; margin: 1rem 0; }
th, td { border: 1px solid #cbd5e1; padding: 0.3rem 0.6rem; text-align: left; vertical-align: top; }
</style>
</head>
<body>
${sections.join("\n")}
</body>
</html>
`;
}
