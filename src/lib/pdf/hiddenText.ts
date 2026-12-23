import { decodePDFRawStream, PDFArray, PDFFlateStream, PDFName, PDFRawStream } from "pdf-lib";
import type { PDFPage } from "pdf-lib";
import { ContentReader } from "../convert/actualText";
import type { Token } from "../convert/actualText";
import type { Box } from "../annotations";

type Matrix = [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** `m` applied after `n`, as PDF writes it: m × n. */
const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
];

/** A number as a PDF writes it: never in exponent form. */
const number = (value: number) => String(Number(value.toFixed(6)));

const SHOWS = new Set(["Tj", "TJ", "'", '"']);
/** Text drawn in this mode cannot be seen: it is there to be selected and searched. */
const INVISIBLE = 3;

/**
 * Text shown in one go: from where its place was set (by BT, Tm, Td, TD, T*, ' or ") to the next
 * such place. Taking all of it away moves nothing else, as the next place does not depend on it.
 */
interface Run {
  /** Where its first letter starts, in the page's own units. */
  start: [number, number];
  /** Whether all of it is invisible. */
  invisible: boolean;
  /** The bytes of its showing operators, with their operands, and what stays in their place. */
  parts: Array<{ start: number; end: number; keep: string }>;
}

/** The invisible runs of text in a content stream, with the bytes that show them. */
function invisibleRuns(content: Uint8Array): Run[] {
  const reader = new ContentReader(content);
  const runs: Run[] = [];
  const saved: Array<{ ctm: Matrix; mode: number }> = [];
  let ctm = IDENTITY;
  let mode = 0;
  let line = IDENTITY;
  let leading = 0;
  let run: Run | null = null;
  /** The place for the next run was just set. */
  let placed = false;
  const operands: Token[] = [];
  let from = reader.offset;
  const numbers = () =>
    operands.map((token) => (token.kind === "number" ? token.value : Number.NaN));
  const moveTo = (x: number, y: number) => {
    line = times([1, 0, 0, 1, x, y], line);
    placed = true;
  };

  for (let token = reader.next(); token; token = reader.next()) {
    if (token.kind !== "operator") {
      operands.push(token);
      continue;
    }
    const op = token.value;
    const values = numbers();
    const to = reader.offset;
    if (op === "q") saved.push({ ctm, mode });
    else if (op === "Q") ({ ctm, mode } = saved.pop() ?? { ctm, mode });
    else if (op === "cm" && values.length === 6 && values.every(Number.isFinite))
      ctm = times(values as Matrix, ctm);
    else if (op === "Tr" && Number.isFinite(values[0])) mode = values[0];
    else if (op === "BT") {
      line = IDENTITY;
      placed = true;
    } else if (op === "ET") {
      run = null;
      placed = false;
    } else if (op === "Tm" && values.length === 6 && values.every(Number.isFinite)) {
      line = values as Matrix;
      placed = true;
    } else if ((op === "Td" || op === "TD") && values.length === 2) {
      if (op === "TD") leading = -values[1];
      moveTo(values[0], values[1]);
    } else if (op === "T*") moveTo(0, -leading);
    else if (op === "TL" && Number.isFinite(values[0])) leading = values[0];

    if (SHOWS.has(op)) {
      // ' and " go to the next line first, which starts a new run.
      if (op !== "Tj" && op !== "TJ") moveTo(0, -leading);
      if (placed || !run) {
        const [, , , , x, y] = times(line, ctm);
        run = { start: [x, y], invisible: true, parts: [] };
        runs.push(run);
        placed = false;
      }
      run.invisible &&= mode === INVISIBLE;
      // ' and " also go to the next line, and " sets the spacing: that stays.
      const keep =
        op === "'"
          ? " T* "
          : op === '"'
            ? ` ${number(values[0])} Tw ${number(values[1])} Tc T* `
            : " ";
      if (op === '"' && !(Number.isFinite(values[0]) && Number.isFinite(values[1]))) {
        run.invisible = false;
      }
      run.parts.push({ start: from, end: to, keep });
    }
    operands.length = 0;
    from = to;
  }
  return runs.filter((item) => item.invisible);
}

const inside = ([x, y]: [number, number], [x1, y1, x2, y2]: Box) =>
  x >= x1 && x <= x2 && y >= y1 && y <= y2;

/**
 * The content stream without the invisible text that starts inside one of `boxes` (in the page's
 * own units), or null when there is none. Such text was read from what lies there, so it goes
 * when that is moved away or covered.
 */
export function withoutInvisibleText(content: Uint8Array, boxes: Box[]): Uint8Array | null {
  const cuts = invisibleRuns(content)
    .filter((run) => boxes.some((box) => inside(run.start, box)))
    .flatMap((run) => run.parts);
  if (cuts.length === 0) return null;
  const kept: number[] = [];
  let at = 0;
  for (const { start, end, keep } of cuts) {
    for (let index = at; index < start; index += 1) kept.push(content[index]);
    // Spaces keep the tokens on either side apart.
    for (let index = 0; index < keep.length; index += 1) kept.push(keep.charCodeAt(index));
    at = end;
  }
  for (let index = at; index < content.length; index += 1) kept.push(content[index]);
  return Uint8Array.from(kept);
}

/** The page's content as one stream of bytes, or null when part of it cannot be read. */
function contentOf(page: PDFPage): Uint8Array | null {
  const contents = page.node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray() : contents ? [contents] : [];
  const parts: Uint8Array[] = [];
  for (const item of streams) {
    const stream = page.doc.context.lookup(item);
    if (stream instanceof PDFRawStream) parts.push(decodePDFRawStream(stream).decode());
    else if (stream instanceof PDFFlateStream) parts.push(stream.getUnencodedContents());
    else return null;
  }
  const joined = new Uint8Array(parts.reduce((sum, part) => sum + part.length + 1, 0));
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
    joined[offset++] = 10;
  }
  return joined;
}

/**
 * Take away the invisible text of a page that starts inside `boxes`: the text read from a picture
 * that was moved or removed, or from words that were replaced. Left there, it would be found twice
 * once the picture is read in its new place. Gives whether anything was taken away.
 */
export function removeInvisibleText(page: PDFPage, boxes: Box[]): boolean {
  if (boxes.length === 0) return false;
  try {
    const content = contentOf(page);
    const kept = content && withoutInvisibleText(content, boxes);
    if (!kept) return false;
    const { context } = page.doc;
    page.node.set(PDFName.of("Contents"), context.register(context.flateStream(kept)));
    return true;
  } catch {
    // A page that cannot be read keeps its content as it is.
    return false;
  }
}
