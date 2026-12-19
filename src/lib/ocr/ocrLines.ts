import type { Box } from "../annotations";
import { BENGALI } from "../scripts";

/** A piece of recognised text on one line, in points from the bottom left of the shown page. */
export interface OcrLine {
  text: string;
  x: number;
  baseline: number;
  width: number;
  /** Font size, from the height of the line. */
  size: number;
  box: Box;
  /** How sure the engine is, from 0 to 100. */
  confidence: number;
  /** Colour of the letters as #rrggbb. */
  color?: string;
}

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The parts of the recognition result that are used. */
export interface RecognizedBlock {
  blocktype?: string | number;
  bbox: Rect;
  paragraphs: Array<{
    lines: Array<{
      bbox: Rect;
      baseline: Rect;
      confidence: number;
      rowAttributes?: { rowHeight?: number; row_height?: number };
      words: Array<{ text: string; bbox: Rect; confidence: number }>;
    }>;
  }>;
}

/** Fonts that draw Bangla with the codes of Latin letters (Bijoy), so their text reads as noise. */
export const LEGACY_BANGLA_FONT = /sutonny|bijoy|[a-z]{4,}mj\b|boishakhi|lekhoni|proshika/i;

/** How much a page draws that is not text. */
export interface PageDrawing {
  /** Curved pieces of shapes; every outlined letter has several. */
  curves: number;
  /** Share of the page covered by its largest picture. */
  picture: number;
}

const letters = (text: string) => text.replace(/\s/g, "").length;

/**
 * Whether a page's text has to be read from its picture: it holds little or no real text, but a
 * scan or many outlined letters; or its text is in a font whose codes are not those letters.
 */
export function mostlyDrawnText(text: string, fontNames: string[], drawing: PageDrawing): boolean {
  const count = letters(text);
  if (count > 0 && fontNames.length > 0) {
    const legacy = fontNames.filter((name) => LEGACY_BANGLA_FONT.test(name)).length;
    if (legacy * 2 >= fontNames.length && !BENGALI.test(text)) return true;
  }
  // Private codes and replacement characters: glyphs without known letters.
  const unknown = text.match(/[\ue000-\uf8ff\ufffd]/g)?.length ?? 0;
  if (count >= 20 && unknown > count * 0.4) return true;
  if (count - unknown >= 200) return false;
  return drawing.curves >= 400 || drawing.picture >= 0.5;
}

const union = (boxes: Rect[]): Rect => ({
  x0: Math.min(...boxes.map((box) => box.x0)),
  y0: Math.min(...boxes.map((box) => box.y0)),
  x1: Math.max(...boxes.map((box) => box.x1)),
  y1: Math.max(...boxes.map((box) => box.y1)),
});

/** Words too doubtful to keep: specks and parts of pictures read as letters. */
const isNoise = (word: { text: string; confidence: number }) =>
  word.confidence < 25 || (word.confidence < 50 && !/[\p{L}\p{N}]/u.test(word.text));

/** Lines of text and pictures from a recognition result made at `scale` pixels per point. */
export function linesFromBlocks(
  blocks: RecognizedBlock[],
  scale: number,
  pageHeight: number,
): { lines: OcrLine[]; pictures: Box[] } {
  const toBox = (rect: Rect): Box => [
    rect.x0 / scale,
    pageHeight - rect.y1 / scale,
    rect.x1 / scale,
    pageHeight - rect.y0 / scale,
  ];
  const lines: OcrLine[] = [];
  const pictures: Box[] = [];
  for (const block of blocks) {
    let found = 0;
    for (const { lines: rows } of block.paragraphs) {
      for (const row of rows) {
        const words = row.words.filter((word) => word.text.trim() && !isNoise(word));
        if (words.length === 0 || row.confidence < 30) continue;
        const height = row.bbox.y1 - row.bbox.y0;
        // Words far apart are columns, answers side by side or cells of a table.
        const groups: Array<typeof words> = [];
        for (const word of words) {
          const previous = groups.at(-1)?.at(-1);
          if (previous && word.bbox.x0 - previous.bbox.x1 < height * 1.2) groups.at(-1)!.push(word);
          else groups.push([word]);
        }
        const rowHeight = row.rowAttributes?.rowHeight ?? row.rowAttributes?.row_height ?? height;
        for (const group of groups) {
          const rect = union(group.map((word) => word.bbox));
          const text = group
            .map((word) => word.text)
            .join(" ")
            // The engine writes a danda that stands apart as a vertical bar or the digit one.
            .replace(/([\u0980-\u09ff]) ?[|](?=\s|$)/g, "$1।")
            .replace(/ ।/g, "।")
            .normalize("NFC");
          // The baseline may slope a little; take it at the middle of the words.
          const { x0, y0, x1, y1 } = row.baseline;
          const middle = (rect.x0 + rect.x1) / 2;
          const slope = x1 > x0 ? (y1 - y0) / (x1 - x0) : 0;
          const baseline = y0 + slope * (middle - x0);
          lines.push({
            text,
            x: rect.x0 / scale,
            baseline: pageHeight - baseline / scale,
            width: (rect.x1 - rect.x0) / scale,
            size: Math.max(4, Math.min(height, rowHeight * 1.3) / scale / 1.15),
            box: toBox(rect),
            confidence:
              group.reduce((sum, word) => sum + word.confidence * word.text.length, 0) /
              group.reduce((sum, word) => sum + word.text.length, 0),
          });
          found += 1;
        }
      }
    }
    if (found === 0) {
      const box = toBox(block.bbox);
      if (box[2] - box[0] >= 24 && box[3] - box[1] >= 24) pictures.push(box);
    }
  }
  return { lines, pictures };
}

/** How sure the engine is of a whole page, from 0 to 100. */
export function pageConfidence(lines: OcrLine[]): number {
  const total = lines.reduce((sum, line) => sum + line.text.length, 0);
  return total > 0
    ? lines.reduce((sum, line) => sum + line.confidence * line.text.length, 0) / total
    : 0;
}

/** Share of the letters of a page that are Bangla, from 0 to 1. */
export function banglaShare(lines: OcrLine[]): number {
  const text = lines.map((line) => line.text).join("");
  const all = text.match(/\p{L}/gu)?.length ?? 0;
  return all > 0 ? (text.match(/[\u0980-\u09ff]/g)?.length ?? 0) / (all * 1.5) : 0;
}

/** Below this, a line is probably in another language than the one it was read in. */
const DOUBTFUL = 62;

/** Whether enough of a page is doubtful to read it once more with other languages. */
export function worthSecondReading(lines: OcrLine[]): boolean {
  const total = lines.reduce((sum, line) => sum + line.text.length, 0);
  const doubtful = lines
    .filter((line) => line.confidence < DOUBTFUL)
    .reduce((sum, line) => sum + line.text.length, 0);
  return doubtful >= 8 && doubtful > total * 0.03;
}

/** The first reading, with its doubtful lines taken from the second where that is surer. */
export function mergeReadings(first: OcrLine[], second: OcrLine[]): OcrLine[] {
  const covers = (a: Box, b: Box) => {
    const width = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
    const height = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
    return width > 0 && height > Math.min(a[3] - a[1], b[3] - b[1]) * 0.5;
  };
  const kept: OcrLine[] = [];
  const replaced: OcrLine[] = [];
  for (const line of first) {
    const others = second.filter((other) => covers(line.box, other.box));
    if (line.confidence < DOUBTFUL && pageConfidence(others) > line.confidence + 8) {
      replaced.push(line);
    } else kept.push(line);
  }
  const added = second.filter(
    (other) =>
      replaced.some((line) => covers(line.box, other.box)) &&
      !kept.some((line) => covers(line.box, other.box)),
  );
  return [...kept, ...added].sort((a, b) => b.baseline - a.baseline || a.x - b.x);
}

/**
 * Recognised lines with the font size that makes their letters as tall as on the page, the same
 * for lines of nearly the same size (one book uses few sizes). `measure` gives the width and the
 * height of a text's ink at 1 pt.
 */
export function withFittedSizes(
  lines: OcrLine[],
  measure: (text: string) => { width: number; height: number },
): OcrLine[] {
  const fitted = lines.map((line) => {
    const { width, height } = measure(line.text);
    const tall = height > 0 ? (line.box[3] - line.box[1]) / height : line.size;
    // Letters can be drawn a little narrower, but not so much that they look squeezed.
    const wide = width > 0 ? line.width / width : tall;
    return Math.max(4, Math.min(tall, wide / 0.72));
  });
  return lines.map((line, index) => {
    const own = fitted[index];
    const near = fitted
      .map((size, other) => ({ size, weight: lines[other].text.length }))
      .filter(({ size }) => Math.abs(size - own) <= own * 0.12)
      .sort((a, b) => a.size - b.size);
    const total = near.reduce((sum, { weight }) => sum + weight, 0);
    let seen = 0;
    const median = near.find(({ weight }) => (seen += weight) * 2 >= total) ?? near[0];
    return { ...line, size: Math.round(median.size * 2) / 2 };
  });
}
