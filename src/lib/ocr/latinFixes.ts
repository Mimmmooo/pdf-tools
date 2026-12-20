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

/** "64 G8" is 64 GB: a size after a number ends in B, not in 8. */
const SIZE = /^([KMGT])8(\/s)?$/;

/** "No:BX0583216": a label and its value, read as one word because the space is small. */
const LABELLED = /^(\p{L}{2,}:)([\p{Lu}\d][\p{L}\d./-]{2,})$/u;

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
  return lines.map((line) => {
    let changed = false;
    const words: OcrWord[] = [];
    line.words.forEach((word, index) => {
      let text = numberWithDigits(word.text);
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
    if (!changed) return line;
    return { ...line, words, text: words.map(({ text }) => text).join(" ") };
  });
}
