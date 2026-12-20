import type { OcrLine } from "./ocrLines";

/**
 * Bangla letters that look alike to the recognition engine: what it writes, and what may be in
 * the picture. The likeliest first.
 */
const LOOKALIKES: Array<[read: string, meant: string]> = [
  ["স্ভ", "ন্ত"],
  ["স্ত", "ন্ত"],
  ["ম্ভ", "ন্ত"],
  ["ম্ত", "ন্ত"],
  ["দ্ত", "ন্ত"],
  ["ন্ত", "ন্তু"],
  ["স্ত", "ন্তু"],
  ["স্ত", "স্তু"],
  ["স্ত", "স্থ"],
  ["স্ব", "ম্ব"],
  ["ষ্ব", "ম্ব"],
  ["ম্ব", "শ্ব"],
  ["ম্প", "ষ্প"],
  ["ল্প", "ল্ল"],
  ["ট্র", "ট্ট"],
  ["ঠ", "ণ্ঠ"],
  ["গ্ত", "ণ্ড"],
  ["ন্ত", "ন্ব"],
  ["স্ত", "ন্ব"],
  ["ী", "াঁ"],
  ["া", "াঁ"],
  ["ো", "োঁ"],
  ["ে", "েঁ"],
  ["ি", "িঁ"],
  ["হু", "হৃ"],
  ["হ", "হৃ"],
  ["ৃ", "ূ"],
  ["ু", "ূ"],
  ["থ", "খ"],
  ["ত", "ভ"],
  ["ড", "ড়"],
  ["য়", "ষ"],
  ["ট", "ঢ"],
  ["টে", "ঢেঁ"],
  ["টেঁ", "ঢেঁ"],
];

/**
 * Misreadings of everyday words that the dictionary lists as well, as misspellings. None of them
 * is a word of its own.
 */
const NEVER_RIGHT: Array<[read: RegExp, meant: string]> = [
  [/^কিন্ত$/, "কিন্তু"],
  [/^দাড়(?=[াি]য়|াল|ান|াত|াও)/, "দাঁড়"],
  [/^কঠ(?=ে|ের|স্বর)/, "কণ্ঠ"],
  [/^বস্ত(?=র$|কে$|ত$)/, "বস্তু"],
  [/^বাশ(?=ের|$)/, "বাঁশ"],
  [/^ঠোট/, "ঠোঁট"],
  [/^[ঢট]েঁ?কি(?=$|র|তে|শ)/, "ঢেঁকি"],
];

/** Words shorter than this are one letter away from too many others. */
const SHORTEST = 3;

/** What a misread word may have been: one kind of letter put right, in one place. */
export function likelyWords(word: string): string[] {
  const found: string[] = [];
  for (const [read, meant] of LOOKALIKES) {
    for (let at = word.indexOf(read); at >= 0; at = word.indexOf(read, at + 1)) {
      const after = word[at + read.length];
      // A sign cannot stand on another sign: that is not how any word is written.
      if (/[\u09be-\u09cc]$/.test(meant) && after && /[\u09be-\u09cc]/.test(after)) continue;
      if (meant.endsWith("ঁ") && after === "ঁ") continue;
      found.push(word.slice(0, at) + meant + word.slice(at + read.length));
    }
  }
  return [...new Set(found)];
}

/** Letters of a word without the marks around it. */
const PARTS = /^([^\u0980-\u09ff]*)([\u0980-\u09e3]+)([^\u0980-\u09e3]*)$/;

/**
 * Bangla words that no dictionary has, but that are one lookalike letter away from one it has.
 * `isKnown` tells whether a word is in the dictionary. Names and rare words stay as they are.
 */
async function corrected(
  lines: OcrLine[],
  isKnown: (word: string) => Promise<boolean>,
): Promise<OcrLine[]> {
  const meant = new Map<string, string>();
  for (const word of new Set(lines.flatMap((line) => line.words.map(({ text }) => text)))) {
    const parts = PARTS.exec(word.normalize("NFC"));
    if (!parts || [...parts[2]].length < SHORTEST) continue;
    const wrong = NEVER_RIGHT.find(([read]) => read.test(parts[2]));
    if (wrong) {
      meant.set(word, parts[1] + parts[2].replace(wrong[0], wrong[1]) + parts[3]);
      continue;
    }
    if (await isKnown(parts[2])) continue;
    for (const other of likelyWords(parts[2])) {
      if (!(await isKnown(other))) continue;
      meant.set(word, parts[1] + other + parts[3]);
      break;
    }
  }
  if (meant.size === 0) return lines;
  return lines.map((line) => {
    if (!line.words.some(({ text }) => meant.has(text))) return line;
    const words = line.words.map((word) => ({ ...word, text: meant.get(word.text) ?? word.text }));
    return { ...line, words, text: words.map(({ text }) => text).join(" ") };
  });
}

/** Lines with their misread Bangla words put right; as they were when there is no dictionary. */
export const correctSpelling = (lines: OcrLine[], isKnown: (word: string) => Promise<boolean>) =>
  corrected(lines, isKnown).catch(() => lines);
