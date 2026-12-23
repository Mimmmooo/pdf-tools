/**
 * Bangla text comes out of a PDF in small pieces, often with wrong widths, so the gaps between
 * them say little about where words end. The space characters that the page really draws do.
 */
import { pdfjsLib } from "../pdfjs";
import { BENGALI, banglaInTypingOrder } from "../scripts";
import { IDENTITY, apply, multiply } from "./pageShapes";
import type { Matrix } from "./pageShapes";
import type { Segment } from "./ruledTables";

/** What a page really draws, from its drawing operations. */
export interface DrawnText {
  /** Where each space character stands, and where it ends. */
  spaces: Array<[x: number, y: number, end: number]>;
  /** Start, end and baseline of each piece of text. */
  runs: Array<[from: number, to: number, y: number]>;
  /** Each piece of text where it is drawn: its place among the drawing steps, its size, and
   * whether it can be seen (not drawn invisibly, as read text over a scan is). */
  shown: Array<{ from: number; to: number; y: number; size: number; order: number; seen: boolean }>;
}

export function drawnText(
  fnArray: number[],
  argsArray: unknown[][],
  base: Matrix = IDENTITY,
): DrawnText {
  const { OPS } = pdfjsLib;
  interface State {
    ctm: Matrix;
    size: number;
    charSpacing: number;
    wordSpacing: number;
    scale: number;
    leading: number;
    mode: number;
  }
  let state: State = {
    ctm: base,
    size: 1,
    charSpacing: 0,
    wordSpacing: 0,
    scale: 1,
    leading: 0,
    mode: 0,
  };
  const stack: State[] = [];
  let line: Matrix = IDENTITY;
  let text: Matrix = IDENTITY;
  const spaces: DrawnText["spaces"] = [];
  const runs: DrawnText["runs"] = [];
  const shown: DrawnText["shown"] = [];
  const move = (x: number, y: number) => {
    line = multiply(line, [1, 0, 0, 1, x, y]);
    text = line;
  };
  fnArray.forEach((fn, index) => {
    const args = argsArray[index] ?? [];
    const [first, second] = args as number[];
    switch (fn) {
      case OPS.save:
        stack.push({ ...state });
        break;
      case OPS.paintFormXObjectBegin: {
        stack.push({ ...state });
        const matrix = args[0] as Matrix | null;
        if (Array.isArray(matrix) && matrix.length === 6) state.ctm = multiply(state.ctm, matrix);
        break;
      }
      case OPS.restore:
      case OPS.paintFormXObjectEnd:
        state = stack.pop() ?? state;
        break;
      case OPS.transform:
        state.ctm = multiply(state.ctm, args as unknown as Matrix);
        break;
      case OPS.beginText:
        line = text = IDENTITY;
        break;
      case OPS.setFont:
        state.size = second;
        break;
      case OPS.setCharSpacing:
        state.charSpacing = first;
        break;
      case OPS.setWordSpacing:
        state.wordSpacing = first;
        break;
      case OPS.setHScale:
        state.scale = first / 100;
        break;
      case OPS.setLeading:
        state.leading = -first;
        break;
      case OPS.setTextRenderingMode:
        state.mode = first;
        break;
      case OPS.setTextMatrix:
        line = text = (Array.isArray(args[0]) ? args[0] : args) as Matrix;
        break;
      case OPS.moveText:
        move(first, second);
        break;
      case OPS.setLeadingMoveText:
        state.leading = second;
        move(first, second);
        break;
      case OPS.nextLine:
        move(0, state.leading);
        break;
      case OPS.showText: {
        let x = 0;
        for (const glyph of (args[0] ?? []) as Array<
          number | { unicode?: string; width?: number; isSpace?: boolean } | null
        >) {
          if (typeof glyph === "number") {
            x -= (glyph / 1000) * state.size * state.scale;
          } else if (glyph) {
            const start = x;
            x +=
              (((glyph.width ?? 0) / 1000) * state.size +
                state.charSpacing +
                (glyph.isSpace ? state.wordSpacing : 0)) *
              state.scale;
            if (glyph.unicode === " " || glyph.unicode === "\u00a0") {
              const matrix = multiply(state.ctm, text);
              spaces.push([...apply(matrix, start, 0), apply(matrix, x, 0)[0]]);
            }
          }
        }
        const matrix = multiply(state.ctm, text);
        const [from, y] = apply(matrix, 0, 0);
        const to = apply(matrix, x, 0)[0];
        runs.push([from, to, y]);
        // Modes 3 and 7 draw nothing.
        const size = Math.abs(state.size) * Math.hypot(matrix[2], matrix[3]);
        shown.push({ from, to, y, size, order: index, seen: state.mode % 4 !== 3 });
        text = multiply(text, [1, 0, 0, 1, x, 0]);
        break;
      }
      default:
        break;
    }
  });
  return { spaces, runs, shown };
}

interface Placed {
  text: string;
  x: number;
  /** Baseline. */
  y: number;
  width: number;
  size: number;
}

/**
 * Put the pieces of Bangla lines together. `sameStyle` tells whether two pieces look the same,
 * `merge` is called for each joined pair, and `lines` are the borders no text runs across.
 */
export function joinBanglaPieces<P extends Placed>(
  pieces: P[],
  { spaces, runs }: Pick<DrawnText, "spaces" | "runs">,
  sameStyle: (a: P, b: P) => boolean,
  { lines = [], merge }: { lines?: Segment[]; merge?: (into: P, added: P) => void } = {},
): P[] {
  if (!pieces.some((piece) => BENGALI.test(piece.text))) return pieces;
  const borders = lines.filter((line) => !line.across);
  const joined: P[] = [];
  /** Start of the piece that was added last, and where it seems to end. */
  let start = 0;
  let end = 0;
  /** Spaces inside that piece, which are in its text already. */
  let inner = 0;
  /** Spaces that pdf.js saw since the last letters. */
  let pending: P[] = [];
  const keepPending = () => {
    joined.push(...pending);
    pending = [];
  };
  for (const piece of pieces) {
    const previous = joined.at(-1);
    if (previous && BENGALI.test(previous.text) && piece.text !== "" && !piece.text.trim()) {
      pending.push(piece);
      continue;
    }
    if (!piece.text) continue;
    const gap = previous ? piece.x - end : Infinity;
    const onLine =
      previous &&
      Math.abs(previous.y - piece.y) < previous.size * 0.2 &&
      Math.abs(previous.size - piece.size) < 0.5 &&
      sameStyle(previous, piece) &&
      // Pieces may overlap: vowel signs such as ে are often written after the letter they sit
      // before. A piece that starts anywhere inside the previous one belongs to it, and so does
      // one after a gap narrower than a letter (wider gaps are columns or table cells).
      piece.x > previous.x - previous.size * 0.2 &&
      // Without a space between them, pieces this close are one word with a wrong width.
      gap < previous.size * (spaces.length ? 1.6 : 1) &&
      !borders.some(
        ({ at, from, to }) =>
          at > start && at < piece.x + 0.5 && from < piece.y + piece.size && to > piece.y,
      );
    if (previous && onLine && BENGALI.test(previous.text + piece.text)) {
      const from = Math.max(start + previous.size * 0.15, end - previous.size * 0.35 - 0.5);
      const between = spaces.filter(
        ([x, y]) =>
          x >= start - 0.5 && x <= piece.x + 0.5 && Math.abs(y - piece.y) < piece.size * 0.3,
      );
      const isSpace = spaces.length
        ? between.length > inner && between.some(([x]) => x >= from)
        : gap > previous.size * 0.12 || pending.length > 0;
      const needed = isSpace && !/\s$/.test(previous.text) && !/^\s/.test(piece.text);
      previous.text += (needed ? " " : "") + piece.text;
      previous.width = Math.max(previous.x + previous.width, piece.x + piece.width) - previous.x;
      merge?.(previous, piece);
      pending = [];
    } else {
      keepPending();
      joined.push({ ...piece });
    }
    start = piece.x;
    inner = piece.text.trim().split(/\s+/).length - 1;
    end = Math.max(piece.x + piece.width, onLine ? end : 0);
  }
  keepPending();
  for (const piece of joined) {
    if (!BENGALI.test(piece.text)) continue;
    piece.text = banglaInTypingOrder(piece.text);
    const right = piece.x + piece.width;
    // Never over the next piece of the line, such as an English word in another font.
    const next = Math.min(
      ...joined
        .filter((other) => Math.abs(other.y - piece.y) < 1 && other.x >= right - 1)
        .map((other) => other.x),
    );
    for (const [from, to, y] of runs) {
      // The end as drawn, but only a little further: the next word may be a piece of its own.
      if (Math.abs(y - piece.y) < 1 && from >= piece.x - 1 && from <= right && to > right) {
        const end = Math.min(to, right + piece.size * 2, Math.max(next, right));
        piece.width = Math.max(piece.width, end - piece.x);
      }
    }
  }
  return joined;
}
