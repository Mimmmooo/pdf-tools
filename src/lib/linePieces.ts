import { unionBoxes } from "./annotations";
import type { Box } from "./annotations";
import type { DrawnText } from "./convert/banglaPieces";
import type { Segment } from "./convert/ruledTables";
import { NEEDS_SHAPING } from "./scripts";

/**
 * Many programs put a mark with the real letters (/ActualText) around every ligature (ff, fi,
 * ffi…). pdf.js ends a piece of text at each mark, so a line with ligatures comes in pieces.
 * Here they become one line again.
 */

interface Piece {
  text: string;
  box: Box;
  x: number;
  width: number;
  baseline: number;
  fontSize: number;
  fontName?: string;
  face?: string | null;
  font: string;
  bold: boolean;
  italic: boolean;
  color?: string;
}

/** A line, with the pieces it was put together from when there are several. */
export type Joined<P> = P & { pieces?: P[] };

/** The name of a font without the letters in front that tell its parts in a PDF from each other. */
const wholeFont = (name: string | undefined) => name?.replace(/^[A-Z]{6}\+/, "");

const sameStyle = (one: Piece, other: Piece) =>
  wholeFont(one.fontName) === wholeFont(other.fontName) &&
  // A part of a font with ligatures only can look like a font of another kind.
  (one.font === other.font || one.fontName !== undefined) &&
  one.bold === other.bold &&
  one.italic === other.italic &&
  Math.abs(one.fontSize - other.fontSize) < one.fontSize * 0.02 &&
  (!one.color || !other.color || one.color === other.color);

/** What stands between two pieces of one line; null when they do not belong together. */
function between(one: Piece, next: Piece, spaces: DrawnText["spaces"]): "" | " " | null {
  const { fontSize: size, baseline } = one;
  const touch = size * 0.05;
  const end = one.x + one.width;
  const gap = next.x - end;
  if (Math.abs(gap) <= touch) return "";
  if (gap < 0) return null;
  // pdf.js leaves out spaces at the ends of a piece. Only a space that the page really draws, and
  // that fills the gap but for what justified lines add, tells words from table cells.
  const filled = spaces.some(
    ([from, y, to]) =>
      Math.abs(y - baseline) < touch &&
      Math.abs(from - end) <= touch &&
      next.x >= to - touch &&
      next.x - to <= size * 0.25,
  );
  return filled ? " " : null;
}

/**
 * Put the pieces of each line together: same baseline, font, size and colour, with nothing but a
 * space between them. `borders` are the lines drawn on the page; no text runs across upright ones.
 * Only pieces drawn one after the other are joined, so old text and an edit over it stay apart.
 */
export function joinLinePieces<P extends Piece>(
  pieces: readonly P[],
  { spaces }: Pick<DrawnText, "spaces">,
  borders: readonly Segment[] = [],
): Array<Joined<P>> {
  const upright = borders.filter((border) => !border.across);
  const lines: P[][] = [];
  const texts: string[] = [];
  for (const piece of pieces) {
    const line = lines.at(-1);
    const last = line?.at(-1);
    const space =
      last &&
      !NEEDS_SHAPING.test(last.text + piece.text) &&
      Math.abs(last.baseline - piece.baseline) < last.fontSize * 0.05 &&
      sameStyle(last, piece) &&
      !upright.some(
        ({ at, from, to }) =>
          at > last.x + last.width - 0.5 &&
          at < piece.x + 0.5 &&
          from < piece.baseline + piece.fontSize * 0.5 &&
          to > piece.baseline,
      )
        ? between(last, piece, spaces)
        : null;
    if (line && typeof space === "string") {
      line.push(piece);
      texts[texts.length - 1] += space + piece.text;
    } else {
      lines.push([piece]);
      texts.push(piece.text);
    }
  }
  return lines.map((line, index) => {
    if (line.length === 1) return line[0];
    const [first] = line;
    const last = line[line.length - 1];
    // Ligatures can come from a part of the font that has no other letters to type with.
    const main = line.reduce((most, piece) =>
      piece.text.length > most.text.length ? piece : most,
    );
    return {
      ...first,
      text: texts[index],
      box: unionBoxes(line.map((piece) => piece.box)),
      width: last.x + last.width - first.x,
      font: main.font,
      fontName: main.fontName,
      face: main.face,
      color: main.color ?? line.find((piece) => piece.color)?.color,
      pieces: line,
    };
  });
}
