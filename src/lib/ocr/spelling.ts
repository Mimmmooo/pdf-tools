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

/**
 * Latin letters that look alike to the recognition engines, above all where a line struck through
 * the text was taken away with the middle of its letters: what they write, and what may be there.
 */
const LATIN_LOOKALIKES: Array<[read: string, meant: string]> = [
  ["c", "e"],
  ["e", "c"],
  ["o", "e"],
  ["n", "h"],
  ["rn", "m"],
  ["cl", "d"],
  ["li", "h"],
  ["ii", "u"],
  ["vv", "w"],
];

/** Misreadings that the dictionary lists as short forms, such as THC, but never are in text. */
const NEVER_RIGHT_LATIN: Array<[read: RegExp, meant: string]> = [
  [/^(t|T)(?:hc|ne|be|lie)$/, "$1he"],
];

/** A Latin word of small letters, maybe with a capital first: not a name in capitals or a code. */
const LATIN_PARTS = /^([^\p{L}\p{N}]*)(\p{Lu}?\p{Ll}{2,})([^\p{L}\p{N}]*)$/u;

/** Words looked up for the Latin words of one picture: names and rare words can be many. */
const MOST_LOOKED_UP = 400;

/**
 * What a misread Latin word may have been: one kind of letter put right, everywhere in it first
 * ("agrood" is "agreed", not "agroed"), then in one place.
 */
export function likelyLatinWords(word: string): string[] {
  const found: string[] = [];
  for (const [read, meant] of LATIN_LOOKALIKES) {
    if (word.includes(read)) found.push(word.replaceAll(read, meant));
  }
  for (const [read, meant] of LATIN_LOOKALIKES) {
    for (let at = word.indexOf(read); at >= 0; at = word.indexOf(read, at + 1)) {
      found.push(word.slice(0, at) + meant + word.slice(at + read.length));
    }
  }
  return [...new Set(found)].filter((other) => other !== word);
}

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
 * Words that no dictionary has, but that are one lookalike letter away from one it has.
 * `isKnown` tells whether a word is in the dictionary. Names and rare words stay as they are.
 */
async function corrected(
  lines: OcrLine[],
  isKnown: (word: string) => Promise<boolean>,
): Promise<OcrLine[]> {
  const meant = new Map<string, string>();
  let lookedUp = 0;
  for (const word of new Set(lines.flatMap((line) => line.words.map(({ text }) => text)))) {
    const latin = LATIN_PARTS.exec(word);
    if (latin) {
      const wrong = NEVER_RIGHT_LATIN.find(([read]) => read.test(latin[2]));
      if (wrong) {
        meant.set(word, latin[1] + latin[2].replace(wrong[0], wrong[1]) + latin[3]);
        continue;
      }
      if (lookedUp >= MOST_LOOKED_UP) continue;
      lookedUp += 1;
      if (await isKnown(latin[2])) continue;
      for (const other of likelyLatinWords(latin[2])) {
        if (lookedUp >= MOST_LOOKED_UP) break;
        lookedUp += 1;
        if (!(await isKnown(other))) continue;
        meant.set(word, latin[1] + other + latin[3]);
        break;
      }
      continue;
    }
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

/** Lines with their misread words put right; as they were when there is no dictionary. */
export const correctSpelling = (lines: OcrLine[], isKnown: (word: string) => Promise<boolean>) =>
  corrected(lines, isKnown).catch(() => lines);
