/**
 * Turn the positioned text of PDF pages into plain text, Markdown, HTML or table rows.
 * Pure functions, so they can be tested without pdf.js.
 */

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
}

/** Group pieces into lines (same baseline, give or take) ordered top to bottom, left to right. */
export function groupLines(pieces: TextPiece[]): TextLine[] {
  const sorted = pieces
    .filter((piece) => piece.text.length > 0)
    .sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: TextLine[] = [];
  for (const piece of sorted) {
    const tolerance = Math.max(1, piece.size * 0.4);
    const line = lines.find((candidate) => Math.abs(candidate.y - piece.y) <= tolerance);
    if (line) {
      line.pieces.push(piece);
      line.size = Math.max(line.size, piece.size);
      line.x = Math.min(line.x, piece.x);
    } else {
      lines.push({ pieces: [piece], y: piece.y, size: piece.size, x: piece.x });
    }
  }
  for (const line of lines) line.pieces.sort((a, b) => a.x - b.x);
  return lines.sort((a, b) => b.y - a.y);
}

/** The text of a line, with a space wherever pieces are visibly apart. */
export function lineText(line: TextLine): string {
  let text = "";
  let end = -Infinity;
  for (const piece of line.pieces) {
    const gap = piece.x - end;
    if (text && gap > piece.size * 0.15 && !text.endsWith(" ") && !piece.text.startsWith(" ")) {
      text += " ";
    }
    text += piece.text;
    end = piece.x + piece.width;
  }
  return text.replace(/\s+$/, "");
}

/** Split the page's lines into paragraphs where the vertical gap is larger than usual. */
export function paragraphs(lines: TextLine[]): TextLine[][] {
  const result: TextLine[][] = [];
  let current: TextLine[] = [];
  lines.forEach((line, index) => {
    const previous = lines[index - 1];
    if (previous) {
      const gap = previous.y - line.y;
      const sizeChanged = Math.abs(previous.size - line.size) > 1;
      if (gap > Math.max(previous.size, line.size) * 1.6 || sizeChanged) {
        result.push(current);
        current = [];
      }
    }
    current.push(line);
  });
  if (current.length) result.push(current);
  return result;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** Body text size of a document: the most common line size. */
export function bodySize(pages: TextLine[][]): number {
  return median(pages.flat().map((line) => Math.round(line.size)));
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

const joinParagraph = (lines: TextLine[]) =>
  lines
    .map(lineText)
    .join(" ")
    .replace(/(\w)- (\w)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();

export interface TextBlock {
  text: string;
  /** Heading level 1 to 3, or 0 for body text. */
  level: number;
  /** Starts on a new page. */
  newPage?: boolean;
}

/** Headings and paragraphs in reading order, for the basic PDF to Word conversion. */
export function toBlocks(pages: TextLine[][]): TextBlock[] {
  const body = bodySize(pages);
  return pages.flatMap((lines, pageIndex) => {
    const blocks: TextBlock[] = [];
    for (const block of paragraphs(lines)) {
      const text = joinParagraph(block);
      if (!text) continue;
      const level = text.length < 160 ? headingLevel(block[0].size, body) : 0;
      blocks.push({ text, level });
    }
    if (pageIndex > 0 && blocks.length > 0) blocks[0].newPage = true;
    return blocks;
  });
}

export function toPlainText(pages: TextLine[][]): string {
  return pages
    .map((lines) => lines.map(lineText).join("\n"))
    .join("\n\n\f\n\n")
    .replace(/\n{4,}/g, "\n\n\n");
}

const BULLET = /^([•◦▪●‣\-–*])\s+/;
const NUMBERED = /^(\d{1,3})[.)]\s+/;

export function toMarkdown(pages: TextLine[][]): string {
  const body = bodySize(pages);
  const blocks: string[] = [];
  for (const lines of pages) {
    for (const block of paragraphs(lines)) {
      const text = joinParagraph(block);
      if (!text) continue;
      const level = headingLevel(block[0].size, body);
      if (level > 0 && text.length < 160) {
        blocks.push(`${"#".repeat(level)} ${text}`);
      } else if (BULLET.test(text)) {
        blocks.push(
          block
            .map((line) => lineText(line).trim())
            .map((line) => (BULLET.test(line) ? `- ${line.replace(BULLET, "")}` : `  ${line}`))
            .join("\n"),
        );
      } else if (NUMBERED.test(text)) {
        blocks.push(text.replace(NUMBERED, "$1. "));
      } else {
        blocks.push(text.replace(/([\\`*_#[\]])/g, "\\$1"));
      }
    }
    blocks.push("---");
  }
  if (blocks.at(-1) === "---") blocks.pop();
  return `${blocks.join("\n\n")}\n`;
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

export function toHtml(pages: TextLine[][], title: string): string {
  const body = bodySize(pages);
  const sections = pages.map((lines, index) => {
    const parts = paragraphs(lines)
      .map((block) => {
        const text = joinParagraph(block);
        if (!text) return "";
        const level = headingLevel(block[0].size, body);
        return level > 0 && text.length < 160
          ? `<h${level}>${escapeHtml(text)}</h${level}>`
          : `<p>${escapeHtml(text)}</p>`;
      })
      .filter(Boolean)
      .join("\n");
    return `<section class="page" aria-label="Page ${index + 1}">\n${parts}\n</section>`;
  });
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>
body { max-width: 46rem; margin: 2rem auto; padding: 0 1rem; font: 16px/1.6 system-ui, sans-serif; color: #1e293b; }
section.page + section.page { border-top: 1px solid #e2e8f0; margin-top: 2rem; padding-top: 2rem; }
</style>
</head>
<body>
${sections.join("\n")}
</body>
</html>
`;
}

/**
 * Split each line into cells where pieces are far apart, for "PDF to Excel". Each page's rows
 * follow the previous page's, with a blank row between pages.
 */
export function toRows(pages: TextLine[][]): string[][] {
  const rows: string[][] = [];
  pages.forEach((lines, pageIndex) => {
    if (pageIndex > 0 && rows.length) rows.push([]);
    for (const line of lines) {
      const cells: string[] = [];
      let cell = "";
      let end = -Infinity;
      for (const piece of line.pieces) {
        const gap = piece.x - end;
        if (cell && gap > piece.size * 1.2) {
          cells.push(cell.trim());
          cell = "";
        } else if (cell && gap > piece.size * 0.15 && !cell.endsWith(" ")) {
          cell += " ";
        }
        cell += piece.text;
        end = piece.x + piece.width;
      }
      if (cell.trim()) cells.push(cell.trim());
      if (cells.length) rows.push(cells);
    }
  });
  return rows;
}

export function toCsv(rows: string[][]): string {
  const quote = (value: string) => {
    // Values that a spreadsheet would treat as a formula are kept as text.
    const safe = /^[=+\-@]/.test(value) && !/^-?\d/.test(value) ? `'${value}` : value;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return rows.map((row) => row.map(quote).join(",")).join("\r\n") + "\r\n";
}
