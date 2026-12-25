import { withWords } from "./ocrLines";
import type { OcrLine, OcrWord } from "./ocrLines";

/** Letters that the engines write for digits: O for 0, and I or l for 1. */
const AS_DIGIT: Record<string, string> = { O: "0", o: "0", I: "1", l: "1" };

/** A number, maybe with signs around it, in which letters may stand for digits. */
const NUMBER = /^([^\p{L}\p{N}]*)([\dOoIl][\dOoIl.,:/-]*[\dOoIl])([^\p{L}\p{N}]*)$/u;

/**
 * "1O5" is 105 and "2,5OO.00" is 2,500.00: in a number, O and I or l are 0 and 1. Only when the
 * digits are most of it, so words such as "lO" or "Ol" stay as they are.
 */
export function numberWithDigits(text: string): string {
  const parts = NUMBER.exec(text);
  if (!parts) return text;
  const digits = parts[2].replace(/\D/g, "").length;
  const letters = parts[2].replace(/[^OoIl]/g, "").length;
  if (letters === 0 || digits < 2 || digits <= letters) return text;
  return parts[1] + parts[2].replace(/[OoIl]/g, (letter) => AS_DIGIT[letter]) + parts[3];
}

/** What Latin signs between Bangla digits were meant to be. */
const AS_BANGLA: Record<string, string> = { $: "১", O: "০", o: "০", "0": "০", "8": "৪", "2": "২" };

/**
 * "$৯৮২" is ১৯৮২: digits that look alike in both scripts, in a number that is mostly Bangla. Among
 * Bangla words, half is enough: "$২" in "হালনাগাদ $২ ডিসেম্বর" is ১২.
 */
export function numberInBangla(text: string, amongBangla = false): string {
  const own = text.match(/[০-৯]/g)?.length ?? 0;
  const others = text.match(/[$Oo082]/g)?.length ?? 0;
  if (others === 0 || own === 0 || own < others) return text;
  if (!amongBangla && (own < 2 || own === others)) return text;
  if (!/^[(]?[$Oo082০-৯][$Oo082০-৯.,:/-]*[).,;:।]*$/.test(text)) return text;
  return text.replace(/[$Oo082]/g, (sign) => AS_BANGLA[sign]);
}

/** A Bangla word of letters, not of digits alone. */
const BANGLA_WORD = /[\u0985-\u09b9\u09dc-\u09df]{2}/;

/** "64 G8" is 64 GB: a size after a number ends in B, not in 8. */
const SIZE = /^([KMGT])8(\/s)?$/;

/** "No:BX0583216": a label and its value, read as one word because the space is small. */
const LABELLED = /^(\p{L}{2,}:)([\p{Lu}\d][\p{L}\d./-]{2,})$/u;

/**
 * A code of capitals and digits, such as INV-20419 or AB12C, with its small letters made capitals
 * where they look the same. A last "s" stays, as in "PDFs" or "IDs".
 */
export function codeInCapitals(text: string): string {
  if (!/\d/.test(text) || /[^\p{Lu}\p{N}cosuvwx./#-]/u.test(text)) return text;
  const capitals = text.match(/\p{Lu}/gu)?.length ?? 0;
  // Small letters that look like their capitals.
  const small = text.match(/[cosuvwx]/g)?.length ?? 0;
  if (small === 0 || capitals < 2 || small >= capitals || /s(?!\p{L})/u.test(text)) return text;
  return text.toUpperCase();
}

/** A bracket on its own, which is mostly the edge of a button or a box: printed ones hold words. */
const isLoneBracket = (word: OcrWord, next: OcrWord | undefined, before: OcrWord | undefined) =>
  /^[[\]]$/.test(word.text) && next?.text !== "]" && before?.text !== "[";

/** A sign on its own that is an icon or a box to tick, not a bullet, an amount or a sum: "©", "⑧". */
const ICON = /^[\p{So}\p{No}@]$/u;
const BULLET = /[■□▪▫●○◦•►▶◆◇]/;

/**
 * An icon before or after a label, as in menus, side bars and forms: far from the word beside it,
 * which the engine is sure of, and a sign on its own or a few the engine is unsure of.
 */
function isIcon(word: OcrWord, beside: OcrWord | undefined, height: number): boolean {
  if (!beside || beside.confidence < 85) return false;
  const gap = Math.max(beside.box[0] - word.box[2], word.box[0] - beside.box[2]);
  if (ICON.test(word.text) && !BULLET.test(word.text)) return gap > height * 0.4;
  return gap > height * 0.5 && word.text.length <= 3 && word.confidence < 65;
}

/** The word as two, each with its share of the box by its letters. */
function split(word: OcrWord, first: string, second: string): OcrWord[] {
  const [left, top, right, bottom] = word.box;
  const at = left + ((right - left) * (first.length + 0.5)) / (first.length + second.length + 1);
  return [
    { ...word, text: first, box: [left, top, at, bottom] },
    { ...word, text: second, box: [at, top, right, bottom] },
  ];
}

/** The same word twice in one place, as when the two readings both kept it: one is enough. */
function isRepeat(word: OcrWord, before: OcrWord | undefined): boolean {
  if (!before || before.text !== word.text) return false;
  const shared = Math.min(word.box[2], before.box[2]) - Math.max(word.box[0], before.box[0]);
  const narrower = Math.min(word.box[2] - word.box[0], before.box[2] - before.box[0]);
  return narrower > 0 && shared > narrower / 2;
}

/** English words of each line with letters and digits that were taken for each other put right. */
export function withLatinFixes(lines: OcrLine[]): OcrLine[] {
  return lines.flatMap((line) => {
    let changed = false;
    let dropped = false;
    const height = line.box[3] - line.box[1];
    const amongBangla = line.words.some(({ text }) => BANGLA_WORD.test(text));
    const words: OcrWord[] = [];
    line.words.forEach((word, index) => {
      const next = line.words[index + 1];
      if (
        isLoneBracket(word, next, line.words[index - 1]) ||
        ((index === 0 || !next) && isIcon(word, next ?? line.words[index - 1], height))
      ) {
        dropped = true;
        return;
      }
      let text = codeInCapitals(numberInBangla(numberWithDigits(word.text), amongBangla));
      const before = line.words[index - 1]?.text;
      if (before && /\d$/.test(before)) text = text.replace(SIZE, "$1B$2");
      const labelled = LABELLED.exec(text);
      if (text !== word.text || labelled) changed = true;
      const parts = labelled
        ? split(word, labelled[1], labelled[2])
        : [text === word.text ? word : { ...word, text }];
      for (const part of parts) {
        if (isRepeat(part, words.at(-1))) changed = true;
        else words.push(part);
      }
    });
    if (dropped) return words.length > 0 ? [withWords(line, words)] : [];
    if (!changed) return [line];
    return [{ ...line, words, text: words.map(({ text }) => text).join(" ") }];
  });
}

/** The letter or number that begins an entry of a list: "A", "B.", "(c)", "4)". */
const ENTRY = /^(\(?)([A-Za-z0-9])([.):]?)$/;

/** Signs that the engines take for each other. */
const ALIKE = [
  "A4",
  "B8",
  "D0O",
  "E3",
  "G6C",
  "I1l",
  "S5",
  "Z2",
  "a4",
  "b6",
  "g9",
  "q9",
  "i1",
  "s5",
];

const areAlike = (one: string, other: string) =>
  ALIKE.some((signs) => signs.includes(one) && signs.includes(other));

/**
 * Lists whose entries follow each other: "4" above "B" and "C" is "A". A column of single signs is
 * put right only when all others in it follow each other, and the wrong one looks like the right.
 */
export function withListsInOrder(lines: OcrLine[]): OcrLine[] {
  const entries = lines
    .flatMap((line) => {
      const parts = ENTRY.exec(line.words[0]?.text ?? "");
      return parts ? [{ line, parts, box: line.words[0].box }] : [];
    })
    .sort((a, b) => b.box[1] - a.box[1]);
  const meant = new Map<OcrLine, string>();
  const heightOf = ({ box }: (typeof entries)[number]) => box[3] - box[1];
  for (const entry of entries) {
    const [, open, sign, close] = entry.parts;
    const middle = (entry.box[0] + entry.box[2]) / 2;
    const column = entries.filter(
      (other) =>
        other.parts[1] === open &&
        other.parts[3] === close &&
        (other.line.angle ?? 0) === (entry.line.angle ?? 0) &&
        Math.abs((other.box[0] + other.box[2]) / 2 - middle) < heightOf(entry) * 0.6 &&
        Math.abs(heightOf(other) - heightOf(entry)) < heightOf(entry) * 0.35,
    );
    const at = column.indexOf(entry);
    // Two neighbours on one side, or one on each: they tell what comes here.
    const codes = column.map(({ parts }) => parts[2].charCodeAt(0));
    const says = (one: number, two: number) => {
      const [first, second] = [codes[at + one], codes[at + two]];
      const letters = [first, second].every((code) => code >= 65);
      if (!letters || second - first !== two - one) return undefined;
      return String.fromCharCode(first - one);
    };
    const wanted = [says(1, 2), says(-1, 1), says(-2, -1)].filter(Boolean) as string[];
    if (wanted.length === 0 || wanted.some((letter) => letter !== wanted[0])) continue;
    if (wanted[0] !== sign && areAlike(sign, wanted[0])) {
      meant.set(entry.line, open + wanted[0] + close);
    }
  }
  if (meant.size === 0) return lines;
  return lines.map((line) => {
    const text = meant.get(line);
    if (!text) return line;
    const words = [{ ...line.words[0], text }, ...line.words.slice(1)];
    return { ...line, words, text: words.map((word) => word.text).join(" ") };
  });
}
