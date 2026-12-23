import type { Box } from "../annotations";
import { BENGALI } from "../scripts";
import type { Frame } from "./frames";

/** A recognised word, in the same points as its line. */
export interface OcrWord {
  text: string;
  box: Box;
  /** From 0 to 100. */
  confidence: number;
}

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
  words: OcrWord[];
  /** Colour of the letters as #rrggbb. */
  color?: string;
  /**
   * The way the line runs when it is not level, in degrees counterclockwise: 90 is up, 270 is down,
   * 180 is upside down. Boxes are places on the page all the same; `width` is along the line.
   */
  angle?: number;
  /** Where a line at a slant stands, which its box does not tell (see `frames.ts`). */
  frame?: Omit<Frame, "angle">;
  /** One word whose upright letters stand below each other. */
  stacked?: true;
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

/** A vowel sign or mark that can only follow a letter, starting a word. */
const MARK_FIRST = /^[\u0981-\u0983\u09bc\u09be-\u09cd\u09d7]/u;
/**
 * A Bangla letter right beside a sign that never stands in a word, Latin letters inside a Bangla
 * word, or a vowel sign after a Latin letter. Before or after a Bangla word they can be right:
 * "PDFটি".
 */
const GLUED = new RegExp(
  [
    "[\\u0980-\\u09ff][=<>@&#*+^_|~\\\\{}[\\]]",
    "[=<>@&#*+^_|~\\\\{}[\\]][\\u0980-\\u09ff]",
    "[\\u0980-\\u09ff][A-Za-z]+[\\u0980-\\u09ff]",
    "[A-Za-z][\\u0981-\\u0983\\u09bc\\u09be-\\u09cd\\u09d7]",
  ].join("|"),
  "u",
);

/**
 * Whether Bangla text taken from a page is broken: some programs (the Mac's among them) give the
 * joined letters of Bangla no letters in the PDF, which then come out as other signs ("দ=াল").
 * `inOrder`: the text has its vowel signs in typing order already.
 */
export function hasBrokenBangla(text: string, { inOrder = true } = {}): boolean {
  // Pieces of one letter or sign tell little, and broken text has many.
  const words = text.split(/\s+/).filter((word) => BENGALI.test(word) && [...word].length > 1);
  // Before vowel signs are put in typing order, one may stand first in a word that is right.
  const broken = words.filter(
    (word) => (inOrder && MARK_FIRST.test(word)) || GLUED.test(word),
  ).length;
  return broken >= 2 && broken >= words.length * 0.08;
}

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

/** Below this the engine is guessing; a line this sure as a whole keeps its doubtful words. */
const SURE_LINE = 60;

/** Words too doubtful to keep: specks and parts of pictures read as letters. */
const isNoise = (word: { text: string; confidence: number }, line: number) =>
  /[\p{L}\p{N}]/u.test(word.text) ? word.confidence < 25 && line < SURE_LINE : word.confidence < 50;

/** Letters are at least this wide for their height, on average over a word. */
const NARROWEST = 0.2;

/** A column of single digits that was taken for one word running up: "oOo" for "6". */
const isSqueezed = ({ text, bbox, confidence }: { text: string; bbox: Rect; confidence: number }) =>
  !BENGALI.test(text) &&
  confidence < 90 &&
  text.length > 1 &&
  bbox.x1 - bbox.x0 < (bbox.y1 - bbox.y0) * text.length * NARROWEST;

const textOf = (words: OcrWord[]) => words.map((word) => word.text).join(" ");

const wordConfidence = (words: OcrWord[]) =>
  words.reduce((sum, word) => sum + word.confidence * word.text.length, 0) /
  Math.max(
    1,
    words.reduce((sum, word) => sum + word.text.length, 0),
  );

const unionBox = (boxes: Box[]): Box => [
  Math.min(...boxes.map((box) => box[0])),
  Math.min(...boxes.map((box) => box[1])),
  Math.max(...boxes.map((box) => box[2])),
  Math.max(...boxes.map((box) => box[3])),
];

/**
 * The engine sometimes gives a word the width of half its line, when a mark of one letter is taken
 * together with later words. Each word ends where the next one starts.
 */
function withoutOverlaps<T extends { bbox: Rect }>(words: T[]): T[] {
  return words.map((word, index) => {
    const next = words[index + 1]?.bbox;
    if (!next || next.x0 <= word.bbox.x0 || word.bbox.x1 <= next.x0) return word;
    const gap = Math.min((next.y1 - next.y0) * 0.2, (next.x0 - word.bbox.x0) * 0.1);
    return { ...word, bbox: { ...word.bbox, x1: next.x0 - gap } };
  });
}

/**
 * Words with the danda, which the engine also writes as a vertical bar, at the end of its word.
 * Other bars are the lines of a table.
 */
function joinMarks(words: OcrWord[]): OcrWord[] {
  const joined: OcrWord[] = [];
  for (const word of words) {
    const previous = joined.at(-1);
    const text = word.text
      .replace(/([\u0980-\u09ff])\|$/, "$1।")
      // No English word starts like this: it is a capital I ("ltem", "lmportant").
      .replace(/^l(?=[bcdfgmnrstvz][a-z]{2})/, "I")
      // Signs of other scripts that look the same, and an "অ্যা" the engine has no letter for.
      .replace(/\u09f7/g, "।")
      .replace(/([\u0980-\u09ff])।+$/, "$1।")
      .replace(/\u09f0/g, "র")
      .replace(/আ্যা?/g, "অ্যা")
      .replace(/^£$/, previous && BENGALI.test(previous.text) ? "ঃ" : "£")
      .normalize("NFC");
    if (previous && text === "।" && previous.text.endsWith("।")) continue;
    if (previous && (text === "।" || (text === "|" && /[\u0980-\u09ff]$/.test(previous.text)))) {
      previous.text += "।";
      previous.box = unionBox([previous.box, word.box]);
    } else if (!/^[|¦_]+$/.test(text)) joined.push({ ...word, text });
  }
  return joinNumbers(joined);
}

/**
 * Amounts in typewriter letters, where the wide gap after the point looks like a space:
 * "1,250. 00", and times: "08: 30". The number of an item in a list, "1. 25 eggs", stays apart.
 */
function joinNumbers(words: OcrWord[]): OcrWord[] {
  return words.reduce<OcrWord[]>((all, word, index) => {
    const before = all.at(-1);
    const isNear =
      before !== undefined && word.box[0] - before.box[2] < (word.box[3] - word.box[1]) * 0.9;
    const isAmount =
      isNear &&
      /^\D?\d{1,3}(,\d{3})*\.$/.test(before.text) &&
      /^\d{1,2}%?$/.test(word.text) &&
      (all.length > 1 || index === words.length - 1);
    const isTime = isNear && /^\d{1,2}:$/.test(before.text) && /^[0-5]\d$/.test(word.text);
    if (!isAmount && !isTime) return [...all, word];
    return [
      ...all.slice(0, -1),
      {
        text: before.text + word.text,
        box: unionBox([before.box, word.box]),
        confidence: Math.min(before.confidence, word.confidence),
      },
    ];
  }, []);
}

/** Whether two words can stand on one line: beside each other, and in letters of about one size. */
function isOneRow(one: { text: string; bbox: Rect }, other: { text: string; bbox: Rect }) {
  if (![one, other].every(hasLetters)) return true;
  const [a, b] = [one.bbox, other.bbox];
  const [low, high] = [a.y1 - a.y0, b.y1 - b.y0].sort((x, y) => x - y);
  return low > high * 0.4 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > low * 0.3;
}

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
        const words = withoutOverlaps(
          row.words.filter((word) => word.text.trim() && !isNoise(word, row.confidence)),
        ).filter((word) => !isSqueezed(word));
        if (words.length === 0 || row.confidence < 30) continue;
        const height = row.bbox.y1 - row.bbox.y0;
        // Words far apart are columns, answers side by side or cells of a table.
        const groups: Array<typeof words> = [];
        // A heading and the small lines beside it may come as one row, as tall as the heading.
        const tall = words.map(({ bbox }) => bbox.y1 - bbox.y0).sort((a, b) => a - b);
        const usual = Math.min(height, tall[tall.length >> 1] * 1.8);
        for (const word of words) {
          const previous = groups.at(-1)?.at(-1);
          if (
            previous &&
            word.bbox.x0 - previous.bbox.x1 < usual * 1.2 &&
            isOneRow(previous, word)
          ) {
            groups.at(-1)!.push(word);
          } else groups.push([word]);
        }
        const isMixed = groups.some(
          (group, at) => at > 0 && !isOneRow(groups[at - 1][0], group[0]),
        );
        const rowHeight = row.rowAttributes?.rowHeight ?? row.rowAttributes?.row_height ?? height;
        for (const group of groups) {
          const rect = union(group.map((word) => word.bbox));
          const read = joinMarks(
            group.map(({ text, bbox, confidence }) => ({ text, confidence, box: toBox(bbox) })),
          );
          if (read.length === 0) continue;
          const text = textOf(read);
          // The baseline may slope a little; take it at the middle of the words.
          const { x0, y0, x1, y1 } = row.baseline;
          const middle = (rect.x0 + rect.x1) / 2;
          const slope = x1 > x0 ? (y1 - y0) / (x1 - x0) : 0;
          const baseline = y0 + slope * (middle - x0);
          const own = isMixed ? rect.y1 - rect.y0 : Math.min(height, rowHeight * 1.3);
          lines.push({
            text,
            x: rect.x0 / scale,
            baseline: pageHeight - (isMixed ? rect.y1 : baseline) / scale,
            width: (rect.x1 - rect.x0) / scale,
            size: Math.max(4, own / scale / 1.15),
            box: toBox(rect),
            confidence: wordConfidence(read),
            words: read,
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

const overlap = (a: Box, b: Box, axis: 0 | 1) =>
  Math.min(a[axis + 2], b[axis + 2]) - Math.max(a[axis], b[axis]);

const sameRow = (a: Box, b: Box) => overlap(a, b, 1) > Math.min(a[3] - a[1], b[3] - b[1]) * 0.5;

/** Not a heading beside small print: their letters differ too much in size. */
const isAlikeTall = (a: Box, b: Box) => {
  const [low, high] = [a[3] - a[1], b[3] - b[1]].sort((x, y) => x - y);
  return high < low * 2.6;
};

const hasLetters = ({ text }: { text: string }) => /[\p{L}\p{N}]/u.test(text);

/** A word of one reading over a word of another: mostly the same place. */
const samePlace = (a: Box, b: Box) =>
  sameRow(a, b) && overlap(a, b, 0) > Math.min(a[2] - a[0], b[2] - b[0]) * 0.5;

/** The same word in two readings, also when one has it a little aside of the other. */
const isSameWord = (one: OcrWord, other: OcrWord) =>
  samePlace(one.box, other.box) ||
  (one.text === other.text && sameRow(one.box, other.box) && overlap(one.box, other.box, 0) >= 0);

const LATIN = /[A-Za-z]/;

/** Surer by this much, the word of another reading is taken. */
const SURER = 8;
/** Words that only one of the readings has must be this sure. */
const SURE_ENOUGH = 60;

/** Latin letters between Bangla words are this sure when they are really there. */
const SURE_LATIN = 85;

/** Marks at the end of a word. */
const ENDING = /[।.,;:!?]+$/;

const digits = (text: string) => text.replace(/[.,:\s]/g, "");

/** Amounts, dates, times and codes: mostly digits. */
const isNumber = (text: string) => (text.match(/\d/g)?.length ?? 0) * 2 > text.length;

/** A number of a better reader is taken when it is this sure. */
const SURE_NUMBER = 80;

/** Whether a word should give way to what another reading has in its place. */
function givesWay(
  word: OcrWord,
  other: OcrWord,
  banglaLine: boolean,
  known: ReadonlySet<string>,
  numbers: boolean,
): boolean {
  if (word.text === other.text) return false;
  // One sign, which no dictionary can tell: "4" for the answer "A", "1" for a bracket.
  if (numbers && word.text.length === 1 && /^[A-Z0-9(){}[\]]$/.test(other.text)) {
    if (!BENGALI.test(word.text) && other.confidence >= 95 && word.confidence < 90) return true;
  }
  // Numbers of the same length: the engine that reads digits better decides when it is sure.
  if (numbers && isNumber(word.text) && isNumber(other.text)) {
    if (digits(word.text).length === digits(other.text).length) {
      return other.confidence >= SURE_NUMBER;
    }
  }
  // The same number, longer: the other reading lost its end ("$48" for "$48,300").
  if (numbers && isNumber(word.text) && isNumber(other.text)) {
    const [own, others] = [digits(word.text), digits(other.text)];
    if (others.length > own.length && others.startsWith(own)) {
      return other.confidence >= SURE_NUMBER;
    }
  }
  // A number that the better reader of digits is sure of is no word: "one" for "2024".
  if (numbers && isNumber(other.text) && !isNumber(word.text) && !BENGALI.test(word.text)) {
    if (other.confidence >= 95 && other.confidence > word.confidence + SURER) return true;
  }
  // Between Bangla words, letters that look like "SA!" are nearly always Bangla read wrongly.
  if (banglaLine && LATIN.test(word.text) && !known.has(word.text)) {
    const guess = word.confidence < SURE_ENOUGH;
    if (BENGALI.test(other.text) && (guess || other.confidence >= Math.min(50, word.confidence))) {
      return true;
    }
  }
  // Short Latin words are in the dictionary too ("AT"), but a Bangla one it knows is likelier.
  if (banglaLine && LATIN.test(word.text) && word.confidence < SURE_LATIN) {
    if (BENGALI.test(other.text) && known.has(other.text)) return true;
  }
  if (banglaLine && LATIN.test(other.text) && other.confidence < SURE_LATIN) {
    if (BENGALI.test(word.text) && known.has(word.text)) return false;
  }
  // A lone "ও" (and) looks like a 3 or an S.
  if (other.text === "ও" && /^[3S5Oe]$/.test(word.text)) return true;
  if (word.text === "ও" && /^[3S5Oe]$/.test(other.text)) return false;
  // The mark at the end of a sentence is small, and one reading often misses it.
  if (word.text.replace(ENDING, "") === other.text.replace(ENDING, "")) {
    const [own, others] = [word, other].map(({ text }) => text.endsWith("।"));
    if (own !== others && !(ENDING.test(word.text) && ENDING.test(other.text))) return others;
  }
  // "8.5" read as "85": a point is easy to miss, and is not seen where there is none.
  if (/\d/.test(word.text) && digits(word.text) === digits(other.text)) {
    const [own, others] = [word, other].map(({ text }) => text.match(/\d[.,:]\d/g)?.length ?? 0);
    if (own !== others) return others > own;
  }
  if (known.has(word.text) !== known.has(other.text)) return known.has(other.text);
  return other.confidence > word.confidence + SURER;
}

const heightOf = ({ box }: OcrWord) => box[3] - box[1];

/**
 * A reading without the words that are really the starts of two rows taken for one tall word,
 * where the other reading has the words themselves.
 */
function withoutSwollen(lines: OcrLine[], others: OcrLine[]): OcrLine[] {
  const rest = others.flatMap((line) => line.words);
  /** Whether sure words of the other reading in two rows stand where a word is. */
  const coversRows = (word: OcrWord) => {
    const under = rest.filter(
      (other) =>
        other.confidence >= SURE_ENOUGH &&
        overlap(word.box, other.box, 0) > 0 &&
        overlap(word.box, other.box, 1) > heightOf(other) * 0.5,
    );
    return under.some((one) => under.some((two) => !sameRow(one.box, two.box)));
  };
  return lines.flatMap((line) => {
    const heights = line.words.map(heightOf).sort((a, b) => a - b);
    const usual = heights[Math.floor((heights.length - 1) / 2)];
    const words = line.words.filter(
      (word) =>
        word.confidence >= SURE_ENOUGH ||
        (heightOf(word) < usual * 1.6 && !coversRows(word)) ||
        !rest.some(
          (other) =>
            other.confidence >= SURE_ENOUGH &&
            heightOf(other) < usual * 1.6 &&
            overlap(word.box, other.box, 0) > 0 &&
            overlap(word.box, other.box, 1) > heightOf(other) * 0.5,
        ),
    );
    if (words.length === line.words.length) return [line];
    return words.length > 0 ? [withWords(line, words)] : [];
  });
}

/** Words that two readings of a page disagree about. */
export function disputedWords(first: OcrLine[], second: OcrLine[]): string[] {
  const texts = (lines: OcrLine[]) =>
    new Set(lines.flatMap((line) => line.words.map((word) => word.text)));
  const [one, two] = [texts(first), texts(second)];
  return [
    ...[...one].filter((text) => !two.has(text)),
    ...[...two].filter((text) => !one.has(text)),
  ];
}

/**
 * One reading from two of the same page: each word as the surer one has it, and the words and
 * lines that only the second one found. `known` holds the disputed words that are in a dictionary.
 */
export function mergeReadings(
  first: OcrLine[],
  second: OcrLine[],
  known: ReadonlySet<string> = new Set(),
  /** Whether the second reading reads digits better, and decides about numbers. */
  numbers = false,
): OcrLine[] {
  const spare = new Set(second.flatMap((line) => line.words));
  first = withoutSwollen(first, second);
  const own = first.flatMap((line) => line.words);
  // One word of the second reading over several of the first: "165." and "68" for "165.00".
  const gone = new Set<OcrWord>();
  const instead = new Map<OcrWord, OcrWord>();
  for (const other of numbers ? spare : []) {
    if (!isNumber(other.text)) continue;
    const under = own
      .filter(
        (word) =>
          !gone.has(word) &&
          sameRow(word.box, other.box) &&
          overlap(word.box, other.box, 0) > (word.box[2] - word.box[0]) * 0.6,
      )
      .sort((a, b) => a.box[0] - b.box[0]);
    if (under.length < 2) continue;
    const box = unionBox(under.map((word) => word.box));
    if (other.box[2] - other.box[0] > (box[2] - box[0]) * 1.5) continue;
    const joined: OcrWord = {
      text: textOf(under),
      box,
      confidence: Math.min(...under.map((word) => word.confidence)),
    };
    // The same, but without the spaces that the first reading saw.
    if (joined.text.replace(/\s/g, "") === other.text) continue;
    if (!givesWay(joined, other, BENGALI.test(joined.text), known, numbers)) continue;
    under.forEach((word) => gone.add(word));
    instead.set(under[0], other);
    spare.delete(other);
  }
  // A name with a point in it, taken apart: "items." and "length" for "items.length".
  for (const other of [...spare]) {
    if (other.confidence < SURE_WORD || !/[\p{L}\d][.@_/][\p{Ll}\d]/u.test(other.text)) continue;
    const under = own
      .filter((word) => !gone.has(word) && samePlace(word.box, other.box))
      .sort((a, b) => a.box[0] - b.box[0]);
    if (under.length < 2 || under.map((word) => word.text).join("") !== other.text) continue;
    if (!under.slice(0, -1).every((word) => /[.@_/]$/.test(word.text))) continue;
    under.forEach((word) => gone.add(word));
    instead.set(under[0], other);
    spare.delete(other);
  }
  // The same with the letters of a heading that the first reading lost or took apart: "B", "G"
  // and "EWS" for "BIG" and "NEWS".
  for (const other of [...spare]) {
    if (other.confidence < SURE_WORD || !/^\p{L}{3,}\p{P}?$/u.test(other.text)) continue;
    if (BENGALI.test(other.text)) continue;
    const under = own
      .filter(
        (word) =>
          !gone.has(word) &&
          overlap(word.box, other.box, 1) > heightOf(word) * 0.5 &&
          overlap(word.box, other.box, 0) > (word.box[2] - word.box[0]) * 0.6,
      )
      .sort((a, b) => a.box[0] - b.box[0]);
    const read = under.map((word) => word.text).join("");
    if (under.length === 0 || under.some((word) => word.text === other.text)) continue;
    if (!isWithin(read, other.text) || (under.length > 1 && under.every(isLongWord(known))))
      continue;
    if (under.length === 1 && read.length >= other.text.length - 1) continue;
    under.forEach((word) => gone.add(word));
    instead.set(under[0], other);
    spare.delete(other);
  }
  // Each word of the second reading belongs to the word of the first that it covers the most.
  const places = new Map<OcrWord, OcrWord[]>();
  for (const other of spare) {
    const home = own
      .filter((word) => !gone.has(word) && samePlace(word.box, other.box))
      .sort((a, b) => overlap(b.box, other.box, 0) - overlap(a.box, other.box, 0))[0];
    if (home) places.set(home, [...(places.get(home) ?? []), other]);
  }
  const merged = first.map((line) => {
    const bangla = line.words.filter((word) => BENGALI.test(word.text)).length;
    const banglaLine = bangla * 2 >= line.words.length && bangla > 0;
    const words = line.words.flatMap((word) => {
      if (gone.has(word)) return instead.has(word) ? [instead.get(word)!] : [];
      const over = (places.get(word) ?? []).sort((a, b) => a.box[0] - b.box[0]);
      over.forEach((other) => spare.delete(other));
      if (over.length === 0) return [word];
      const box = unionBox(over.map((entry) => entry.box));
      // The same word, but the engine lost most of its place.
      if (over.length === 1 && over[0].text === word.text) {
        if (over[0].box[2] - over[0].box[0] > (word.box[2] - word.box[0]) * 1.5) return over;
        // Read alike twice, it is as sure as the surer reading.
        return [{ ...word, confidence: Math.max(word.confidence, over[0].confidence) }];
      }
      // Words the second reading did not tell apart, or only a part of the word.
      const [wide, own] = [box[2] - box[0], word.box[2] - word.box[0]];
      const isPart = word.text.includes(textOf(over).replace(/\s/g, "").slice(0, 3));
      // Wider only where this reading has other words; else this reading lost the rest of it:
      // "$48" for "$48,300".
      const joinsOthers = line.words.some(
        (other) =>
          other !== word && overlap(other.box, box, 0) > (other.box[2] - other.box[0]) * 0.3,
      );
      if ((wide > own * 1.5 && joinsOthers) || (wide < own * 0.6 && isPart)) return [word];
      const other: OcrWord = {
        text: textOf(over),
        box,
        confidence: Math.min(...over.map((entry) => entry.confidence)),
      };
      return givesWay(word, other, banglaLine, known, numbers) ? over : [word];
    });
    return { line, words };
  });

  // Words the first reading missed inside or right beside its lines.
  for (const word of [...spare]) {
    if (word.confidence < SURE_ENOUGH) continue;
    // A mark that a word beside it ends with already.
    if (!/[\p{L}\p{N}]/u.test(word.text) && isRepeated(word, merged)) {
      spare.delete(word);
      continue;
    }
    const home = merged.find(({ line, words }) => {
      const height = line.box[3] - line.box[1];
      return (
        sameRow(line.box, word.box) &&
        (!hasLetters(word) || isAlikeTall(line.box, word.box)) &&
        word.box[0] < line.box[2] + height * 1.2 &&
        word.box[2] > line.box[0] - height * 1.2 &&
        !words.some((other) => isSameWord(other, word))
      );
    });
    if (!home) continue;
    home.words.push(word);
    spare.delete(word);
  }

  const lines = merged.map(({ line, words }) => {
    words.sort((a, b) => a.box[0] - b.box[0]);
    return withWords(
      line,
      words.filter((word, index) => !isDoubled(word, words[index - 1])),
    );
  });

  // Whole lines it missed go after the line above them.
  for (const line of second) {
    const words = line.words.filter(
      (word) =>
        spare.has(word) &&
        word.confidence >= SURE_ENOUGH &&
        !lines.some((other) => other.words.some((own) => isSameWord(own, word))),
    );
    if (words.length === 0) continue;
    const added = withWords(line, words);
    let above = -1;
    lines.forEach((other, index) => {
      if (other.baseline < added.baseline || overlap(other.box, added.box, 0) <= 0) return;
      if (above < 0 || other.baseline <= lines[above].baseline) above = index;
    });
    lines.splice(above + 1, 0, added);
  }
  return tidyLines(lines);
}

/** A word that both engines should have: letters are missing in the other reading. */
const SURE_WORD = 85;

/** Whether the letters of one text are all in another, in their order. */
function isWithin(text: string, whole: string): boolean {
  let at = 0;
  for (const letter of whole) if (letter === text[at]) at += 1;
  return at === text.length;
}

/** Whole words that stand side by side were not one word. */
const isLongWord = (known: ReadonlySet<string>) => (word: OcrWord) =>
  word.text.length > 1 && known.has(word.text);

/** A mark that is drawn over the end of the word before it, which has it already. */
const isDoubled = (mark: OcrWord, before: OcrWord | undefined) =>
  before !== undefined &&
  !/[\p{L}\p{N}]/u.test(mark.text) &&
  /[\p{L}\p{N}]/u.test(before.text) &&
  overlap(mark.box, before.box, 0) > 0 &&
  [...mark.text].every((sign) => before.text.slice(-3).includes(sign));

const isRepeated = (mark: OcrWord, lines: Array<{ words: OcrWord[] }>) =>
  lines.some(({ words }) =>
    words.some(
      (word) =>
        [...mark.text].every((sign) => word.text.includes(sign)) &&
        sameRow(word.box, mark.box) &&
        -overlap(word.box, mark.box, 0) < heightOf(word) * 0.5,
    ),
  );

export const withWords = (line: OcrLine, words: OcrWord[]): OcrLine => {
  const box = unionBox(words.map((word) => word.box));
  return {
    ...line,
    words,
    text: textOf(words),
    x: box[0],
    width: box[2] - box[0],
    box,
    confidence: wordConfidence(words),
  };
};

/** Lines that came in parts as one, each below the lines above it. */
export function tidyLines(lines: OcrLine[]): OcrLine[] {
  const whole: OcrLine[] = [];
  for (const line of lines) {
    let joined = line;
    for (;;) {
      const at = whole.findIndex((other) => {
        const height = Math.min(other.box[3] - other.box[1], joined.box[3] - joined.box[1]);
        const gap = -overlap(other.box, joined.box, 0);
        return (
          sameRow(other.box, joined.box) &&
          (![other, joined].every(hasLetters) || isAlikeTall(other.box, joined.box)) &&
          gap < height * 1.2 &&
          // Words around those of the other part belong to it; the same words again do not.
          !other.words.some((word) =>
            joined.words.some((second) => samePlace(word.box, second.box)),
          )
        );
      });
      if (at < 0) break;
      const [other] = whole.splice(at, 1);
      const longer = other.width >= joined.width ? other : joined;
      joined = withWords(
        longer,
        [...other.words, ...joined.words].sort((a, b) => a.box[0] - b.box[0]),
      );
    }
    const below = whole.findIndex(
      (other) =>
        other.baseline < joined.baseline &&
        !sameRow(other.box, joined.box) &&
        overlap(other.box, joined.box, 0) > 0,
    );
    if (below < 0) whole.push(joined);
    else whole.splice(below, 0, joined);
  }
  return whole.map((line) => {
    const words = joinNumbers(line.words);
    return words.length === line.words.length ? line : withWords(line, words);
  });
}

/** A gap this wide, in line heights, may part two columns; spaces are narrower. */
const GUTTER = 0.6;

/**
 * Lines that run from one column over into the next, as two. The columns are told by the lines
 * above and below: they begin in the same place and none of them crosses the gap. Where columns
 * stand as near to each other as words do, more lines have to agree, each with one beside it.
 */
function splitAtGutters(lines: OcrLine[]): OcrLine[] {
  const all = lines.map((line) => ({
    line,
    /** Where words begin after a wide gap, and the line itself. */
    starts: line.words
      .filter(
        ({ box }, at) =>
          at === 0 || box[0] - line.words[at - 1].box[2] > heightOfLine(line) * GUTTER,
      )
      .map(({ box }) => box[0]),
    hasNeighbour: lines.some(
      (other) => sameRow(other.box, line.box) && other.box[2] <= line.box[0] + 1,
    ),
  }));
  const split = (line: OcrLine): OcrLine[] => {
    const height = heightOfLine(line);
    const near = all.filter(
      ({ line: other }) =>
        !sameRow(other.box, line.box) &&
        -overlap(other.box, line.box, 1) < height * 6 &&
        heightOfLine(other) < height * 1.6 &&
        height < heightOfLine(other) * 1.6,
    );
    const at = line.words.findIndex(({ box }, index) => {
      if (index < 2 || line.words.length - index < 2) return false;
      const from = line.words[index - 1].box[2];
      const middle = (from + box[0]) / 2;
      const crosses = near.some(({ line: other }) =>
        other.words.some((word) => word.box[0] < middle && word.box[2] > middle),
      );
      if (crosses) return false;
      const isWide = box[0] - from >= height * GUTTER;
      const alike = near.filter(({ starts, hasNeighbour }) =>
        isWide
          ? starts.some((start) => Math.abs(start - box[0]) < height * 0.5)
          : hasNeighbour && Math.abs(starts[0] - box[0]) < height * 0.25,
      );
      return alike.length >= (isWide ? 2 : 3);
    });
    if (at < 0) return [line];
    return [
      withWords(line, line.words.slice(0, at)),
      ...split(withWords(line, line.words.slice(at))),
    ];
  };
  return lines.flatMap(split);
}

const heightOfLine = ({ box }: OcrLine) => box[3] - box[1];

/** Lines nearer than this to the line above, in heights, go on with it; table rows stand apart. */
const LEADING = 0.95;

/**
 * Lines in the order they are read: a paragraph or a label of several lines as a whole, then the
 * one beside it. The rows of tables stay rows. So what is selected in one place takes nothing
 * from another.
 */
export function inReadingOrder(all: OcrLine[]): OcrLine[] {
  const lines = splitAtGutters(all);
  const follows = (line: OcrLine, above: OcrLine) => {
    const [one, two] = [heightOfLine(line), heightOfLine(above)];
    const gap = above.box[1] - line.box[3];
    const wide = Math.min(line.width, above.width);
    return (
      line.baseline < above.baseline &&
      Math.max(one, two) < Math.min(one, two) * 1.7 &&
      gap < Math.max(one, two) * LEADING &&
      gap > -Math.min(one, two) * 0.5 &&
      overlap(line.box, above.box, 0) > wide * 0.5
    );
  };
  const blocks: OcrLine[][] = [];
  for (const line of [...lines].sort((a, b) => b.box[3] - a.box[3])) {
    const home = blocks.find((block) => follows(line, block[block.length - 1]));
    if (home) home.push(line);
    else blocks.push([line]);
  }
  const words = (block: OcrLine[]) =>
    block.reduce((sum, line) => sum + (line.text.match(/\p{L}{2,}/gu)?.length ?? 0), 0);
  // Cells hold a word or a number; running text holds more on every line.
  const running = new Map<OcrLine, OcrLine[]>();
  for (const block of blocks) {
    if (block.length < 2 || words(block) < block.length * 2) continue;
    for (const line of block) running.set(line, block);
  }
  const grids = gridsOf(lines.filter((line) => !running.has(line)));
  const done = new Set<OcrLine>();
  return lines.flatMap((line) => {
    if (done.has(line)) return [];
    const block = running.get(line) ?? grids.get(line) ?? [line];
    block.forEach((one) => done.add(one));
    return block;
  });
}

/**
 * Cells that stand in rows and columns, as in a table, with each of them its whole table, row by
 * row. The engine may give a column of it before the rows beside it.
 */
function gridsOf(cells: OcrLine[]): Map<OcrLine, OcrLine[]> {
  const rows: OcrLine[][] = [];
  for (const cell of [...cells].sort((a, b) => b.box[3] - a.box[3])) {
    const row = rows.find((one) => one.every((other) => sameRow(cell.box, other.box)));
    if (row) row.push(cell);
    else rows.push([cell]);
  }
  for (const row of rows) row.sort((a, b) => a.box[0] - b.box[0]);
  rows.sort((a, b) => b[0].box[3] - a[0].box[3]);
  /** Whether a row goes on with the one above it: as many cells, each below its own. */
  const goesOn = (row: OcrLine[], above: OcrLine[]) =>
    row.length >= 2 &&
    row.length === above.length &&
    above[0].box[1] - row[0].box[3] < heightOfLine(row[0]) * 2.5 &&
    row.every((cell, at) => overlap(cell.box, above[at].box, 0) > 0);
  const grids = new Map<OcrLine, OcrLine[]>();
  let grid: OcrLine[][] = [];
  const close = () => {
    if (grid.length >= 2) for (const cell of grid.flat()) grids.set(cell, grid.flat());
  };
  for (const row of rows) {
    if (grid.length > 0 && goesOn(row, grid[grid.length - 1])) grid.push(row);
    else {
      close();
      grid = [row];
    }
  }
  close();
  return grids;
}

/** Lines of a page in another language without the Bangla letters that specks were taken for. */
export function withoutStrayBangla(lines: OcrLine[]): OcrLine[] {
  // Without any Bangla word, a lone Bangla digit or letter is a ring or a dot taken for one.
  const lone = hasSureBangla(lines) ? null : /^[^\p{L}]*[\u0980-\u09ff]{1,2}[^\p{L}]*$/u;
  return lines.flatMap((line) => {
    const words = line.words.filter(
      (word) => !BENGALI.test(word.text) || (word.confidence >= 80 && !lone?.test(word.text)),
    );
    if (words.length === line.words.length) return [line];
    return words.length > 0 ? [withWords(line, words)] : [];
  });
}

/** Whether more than a sign here and there was read, as the leaves and stones of a photo are. */
export const hasWords = (lines: OcrLine[], sure = 0) =>
  lines.some(({ words }) =>
    words.some(({ text, confidence }) => confidence >= sure && /[\p{L}\p{N}\p{M}]{3}/u.test(text)),
  );

/** Whether some Bangla is surely there: a sure word, not a digit that looks alike in both scripts. */
export function hasSureBangla(lines: OcrLine[]): boolean {
  const words = lines.flatMap((line) => line.words);
  const sure = words.filter(
    ({ text, confidence }) => confidence >= 80 && /^\P{L}*[\u0980-\u09ff]{2,}\P{L}*$/u.test(text),
  );
  const count = (some: OcrWord[]) => some.reduce((sum, { text }) => sum + text.length, 0);
  return sure.length > 0 && count(sure) >= count(words) * 0.02;
}

/** Whether a reading as a whole makes sense: its letters are sure on average. */
export function isSure(lines: OcrLine[]): boolean {
  const words = lines.flatMap((line) => line.words);
  const letters = words.reduce((sum, { text }) => sum + text.length, 0);
  const sure = words.reduce((sum, { text, confidence }) => sum + text.length * confidence, 0);
  return letters > 0 && sure / letters >= 80;
}

/** Whether words are missing or doubtful enough to look again for text in odd places. */
export function worthLookingCloser(lines: OcrLine[]): boolean {
  return lines.some((line) => line.words.some((word) => word.confidence < SURE_ENOUGH));
}

/**
 * Without the marks that parts of photos and drawings are taken for. A few letters on their own
 * must be very sure, unless they stand beside sure text: a number in a table.
 */
export function withoutNoise(lines: OcrLine[]): OcrLine[] {
  const count = (line: OcrLine) => line.text.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  const text = lines.filter((line) => count(line) > 0 && line.confidence >= 45);
  const sure = text.filter(
    (line) => line.confidence >= (count(line) > 5 ? 45 : count(line) > 3 ? 75 : 85),
  );
  const isCode = sure.filter(({ text: own }) => /[{([]$|;$/.test(own)).length >= 2;
  return lines.filter((line) =>
    text.includes(line)
      ? sure.includes(line) ||
        sure.some((other) => sameRow(line.box, other.box)) ||
        isInColumn(line, sure)
      : isCode && isClosing(line, sure),
  );
}

/** Whether a line closes a block of code: "}", "});" as tall as the lines around it. */
function isClosing(line: OcrLine, sure: OcrLine[]): boolean {
  if (line.confidence < 85 || !/^[{}()[\]]{1,4}[;,]?$/.test(line.text)) return false;
  const height = heightOfLine(line);
  return sure.some((other) => {
    const own = heightOfLine(other);
    const gap = Math.max(other.box[1] - line.box[3], line.box[1] - other.box[3]);
    return height > own * 0.6 && height < own * 1.6 && gap < own * 5;
  });
}

/** Whether a number stands in one column with other numbers: "0" at the foot of a chart's axis. */
function isInColumn(line: OcrLine, sure: OcrLine[]): boolean {
  if (!isNumber(line.text)) return false;
  const height = heightOfLine(line);
  const near = sure.filter(
    (other) =>
      isNumber(other.text) &&
      Math.abs(heightOfLine(other) - height) < height * 0.4 &&
      [0, 2].some((side) => Math.abs(other.box[side] - line.box[side]) < height * 0.5),
  );
  return near.length >= 2;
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
