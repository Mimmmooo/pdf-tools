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

/** `sized`: also of the same size, which small capitals are not. */
const sameStyle = (one: Piece, other: Piece, sized = true) =>
  wholeFont(one.fontName) === wholeFont(other.fontName) &&
  // A part of a font with ligatures only can look like a font of another kind.
  (one.font === other.font || one.fontName !== undefined) &&
  one.bold === other.bold &&
  one.italic === other.italic &&
  (sized
    ? Math.abs(one.fontSize - other.fontSize) < one.fontSize * 0.02
    : Math.min(one.fontSize, other.fontSize) > Math.max(one.fontSize, other.fontSize) * 0.6) &&
  (!one.color || !other.color || one.color === other.color);

/**
 * Small capitals: smaller capitals of the same font on the same baseline, close to the letters
 * before or after them. Their text may come lower case, from the letters the page says they are.
 */
const isSmallCapital = (one: Piece, next: Piece, met: Meeting) =>
  one.fontName !== undefined &&
  met !== null &&
  (met.kind === "touch" || met.room <= Math.max(one.fontSize, next.fontSize) * 0.6);

/**
 * How two pieces of one line meet: touching, or with room between them that the page fills with a
 * space it draws, or that one drawing operation of the page spans.
 */
type Meeting = { kind: "touch" } | { kind: "space" | "drawn" | "near"; room: number } | null;

function meeting(
  one: Piece,
  next: Piece,
  { spaces, runs }: Pick<DrawnText, "spaces" | "runs">,
): Meeting {
  const { fontSize: size, baseline } = one;
  const touch = size * 0.05;
  const end = one.x + one.width;
  const gap = next.x - end;
  // pdf.js itself takes room narrower than a tenth of the size for none, and room up to 0.6 of it
  // for a space; cells of a table stand further apart.
  if (gap >= -touch && gap <= size * 0.1) return { kind: "touch" };
  if (gap < 0) return null;
  // pdf.js leaves out spaces at the ends of a piece. A space that the page really draws in the gap
  // tells words from table cells, which only have room between them.
  const space = spaces.find(
    ([from, y, to]) =>
      Math.abs(y - baseline) < touch && from >= end - touch && to <= next.x + touch && to > from,
  );
  if (space) return { kind: "space", room: gap - (space[2] - space[0]) };
  // Typesetters such as TeX draw no spaces: they write a line, stretched to fill it, in one
  // operation, which pdf.js cuts at each wider gap.
  const drawn = runs.some(
    ([from, to, y]) =>
      Math.abs(y - baseline) < touch && from <= one.x + touch && to >= next.x + next.width - touch,
  );
  if (drawn) return { kind: "drawn", room: gap };
  return gap <= size * 0.6 ? { kind: "near", room: gap } : null;
}

/**
 * Whether the room between two pieces is a widened space: justified and spaced-out lines widen
 * all their spaces alike, while a gap to a table cell stands on its own.
 */
function isWidenedSpace(one: Piece, met: Meeting, others: readonly Meeting[]) {
  if (!met || met.kind === "touch") return met !== null;
  const size = one.fontSize;
  const { kind, room } = met;
  // Room that pdf.js would take for a space; a drawn space only leaves what justifying adds.
  if (room <= size * (kind === "space" ? 0.25 : 0.6)) return true;
  // A sentence ends in a wider space.
  if (kind === "drawn" && room <= size * 1.2 && /[.,;:!?)]$/.test(one.text)) return true;
  if (room > size * 4) return false;
  const alike = others.filter(
    (other) =>
      other?.kind === kind && Math.abs(other.room - room) <= Math.max(size * 0.12, room * 0.1),
  );
  // Without drawn spaces, two cells drawn in one go can stand as far apart as two words.
  return alike.length >= (kind === "space" ? 2 : 3);
}

/**
 * pdf.js puts a space between letters drawn further apart than usual ("L e t t e r s"). When the
 * page draws no space there, the letters are one word spaced out.
 */
function withoutAddedSpaces<P extends Piece>(piece: P, { spaces }: Pick<DrawnText, "spaces">): P {
  // Pages that draw no spaces at all (TeX) only leave out spaces in what is clearly spaced out.
  const pattern = spaces.length > 0 ? /^\S( \S)+$/u : /^\S( \S){2,}$/u;
  if (!pattern.test(piece.text)) return piece;
  const touch = piece.fontSize * 0.05;
  const drawn = spaces.some(
    ([from, y]) =>
      Math.abs(y - piece.baseline) < touch &&
      from > piece.x + touch &&
      from < piece.x + piece.width - touch,
  );
  return drawn ? piece : { ...piece, text: piece.text.replace(/ /g, "") };
}

/**
 * Put the pieces of each line together: same baseline, font, size and colour, with nothing but a
 * space between them. `borders` are the lines drawn on the page; no text runs across upright ones.
 * Only pieces drawn one after the other are joined, so old text and an edit over it stay apart.
 */
export function joinLinePieces<P extends Piece>(
  given: readonly P[],
  drawn: Pick<DrawnText, "spaces" | "runs">,
  borders: readonly Segment[] = [],
): Array<Joined<P>> {
  const upright = borders.filter((border) => !border.across);
  const pieces = given.map((piece) => withoutAddedSpaces(piece, drawn));
  const meetings = pieces.map((piece, index) => {
    const last = pieces[index - 1];
    if (
      !last ||
      NEEDS_SHAPING.test(last.text + piece.text) ||
      Math.abs(last.baseline - piece.baseline) >= last.fontSize * 0.05 ||
      upright.some(
        ({ at, from, to }) =>
          at > last.x + last.width - 0.5 &&
          at < piece.x + 0.5 &&
          from < piece.baseline + piece.fontSize * 0.5 &&
          to > piece.baseline,
      )
    ) {
      return null;
    }
    return meeting(last, piece, drawn);
  });
  // The other meetings along the same line, to tell spaces widened alike from lone gaps.
  const along = (index: number) => {
    let from = index;
    while (from > 0 && meetings[from - 1]) from -= 1;
    let to = index;
    while (meetings[to + 1]) to += 1;
    return meetings.slice(from, to + 1);
  };
  const lines: P[][] = [];
  const texts: string[] = [];
  pieces.forEach((piece, index) => {
    const last = pieces[index - 1];
    const met = meetings[index];
    const joins =
      last &&
      met &&
      // Small capitals are smaller letters of the same font touching the capitals.
      sameStyle(last, piece, !isSmallCapital(last, piece, met)) &&
      isWidenedSpace(last, met, along(index));
    if (joins) {
      lines[lines.length - 1].push(piece);
      texts[texts.length - 1] += (met.kind === "touch" ? "" : " ") + piece.text;
    } else {
      lines.push([piece]);
      texts.push(piece.text);
    }
  });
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
