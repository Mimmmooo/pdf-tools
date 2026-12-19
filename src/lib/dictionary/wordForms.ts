import { BENGALI, banglaInTypingOrder } from "../scripts";
import type { WordLanguage } from "./entries";

export const wordLanguage = (text: string): WordLanguage => (BENGALI.test(text) ? "bn" : "en");

/** Text selected in a PDF as one line: words split at a line end are joined again. */
export function cleanSelection(text: string): string {
  return banglaInTypingOrder(
    text
      .normalize("NFKC") // "ﬁ" and other joined letters
      .replace(/[\u00ad\u200b\ufeff]|(?![\t\n\r])\p{Cc}/gu, "") // also letters a font has no text for
      .replace(/(\p{L})[-\u2010]\s*\n\s*(?=\p{Ll})/gu, "$1")
      .replace(/\s+/g, " "),
  )
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .replace(/[^\p{L}\p{N}\p{M}]+$/u, "");
}

/** How words are compared: lowercase, without accents and with plain apostrophes. */
export function wordKey(text: string): string {
  const plain = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u2018\u2019\u02bc`]/g, "'")
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
  if (BENGALI.test(plain)) return plain.replace(/[\u200c\u200d]/g, "");
  return plain
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC");
}

/** Endings of regular English forms, with what stands there in the word itself. */
const ENGLISH_ENDINGS: Array<[ending: RegExp, bases: string[]]> = [
  [/'s$|s'$|'$/, [""]],
  [/n't$/, [""]],
  [/'(?:ll|ve|re|d|m)$/, [""]],
  [/ies$/, ["y", "ie"]],
  [/ves$/, ["f", "fe", "ve"]],
  [/(?<=s|x|z|ch|sh|o)es$/, [""]],
  [/(?<!s)s$/, [""]],
  [/ied$/, ["y", "ie"]],
  [/(?<=\1([bdfgklmnprstvz]))(?:ed|ing|er|est)$/, ["", "-1"]],
  [/ying$/, ["y", "ie"]],
  [/(?:ed|ing)$/, ["", "e"]],
  [/(?:ier|iest)$/, ["y"]],
  [/(?:er|est)$/, ["", "e"]],
  [/ily$/, ["y"]],
  [/bly$/, ["ble"]],
  [/ically$/, ["ic"]],
  [/ly$/, ["", "le"]],
];

/** Parts that make a new word from another one, with a hint of what they do. */
const ENGLISH_PARTS: Array<[part: RegExp, bases: string[]]> = [
  [/^(?:un|non|re|pre|over|under|mis|dis|anti|counter|inter|multi|semi|super|sub|co|de)-?/, [""]],
  [/iness$/, ["y"]],
  [/(?:ness|less|ful|like|ish|wise|ship|hood|dom)$/, [""]],
  [/(?:able|ible)$/, ["", "e"]],
  [/(?:ization|isation)$/, ["ize", "ise", ""]],
  [/(?:ize|ise|ism|ist|ity|y)$/, ["", "e"]],
  [/ment$/, [""]],
];

/** Endings of Bangla words: articles, plurals, cases and "also"/"only". */
const BANGLA_ENDINGS = (
  "গুলোকে গুলিকে গুলোতে গুলোর গুলির গুলো গুলি দেরকে দিগকে সমূহের সমূহ বৃন্দ খানা খানি " +
  "টিকে টাকে টিতে টাতে টির টার েরা দের য়ের তেই েও েই টি টা কে তে রা ের য় র ে ও ই"
)
  .normalize("NFC")
  .split(" ");

const MINIMUM = 2;

function withEndings(word: string, endings: Array<[ending: RegExp, bases: string[]]>): string[] {
  const found: string[] = [];
  for (const [ending, bases] of endings) {
    const match = ending.exec(word);
    if (!match) continue;
    const stem = word.slice(0, match.index) + word.slice(match.index + match[0].length);
    for (const base of bases) {
      const form = base === "-1" ? stem.slice(0, -1) : stem + base;
      if (form.length >= MINIMUM && form !== word) found.push(form);
    }
  }
  return found;
}

/** Words that `key` may be a regular form of, the most likely first. */
export function baseForms(key: string, language: WordLanguage): string[] {
  if (language === "bn") {
    // "বইগুলোতেও": endings come one after another. The fewest and longest taken off come first.
    const forms = new Set([key]);
    let words = [key];
    for (let pass = 0; pass < 3; pass += 1) {
      words = words.flatMap((word) =>
        BANGLA_ENDINGS.filter((ending) => word.endsWith(ending))
          .map((ending) => word.slice(0, -ending.length))
          .filter((stem) => [...stem].length >= MINIMUM && !stem.endsWith("্")),
      );
      words.forEach((word) => forms.add(word));
    }
    forms.delete(key);
    return [...forms];
  }
  const spellings = [key];
  // "well-known" and "wellknown", "colour" and "color".
  if (key.includes("-")) spellings.push(key.replace(/-/g, " "), key.replace(/-/g, ""));
  const direct = withEndings(key, ENGLISH_ENDINGS);
  const again = direct.flatMap((form) => withEndings(form, ENGLISH_ENDINGS.slice(0, 7)));
  return [...new Set([...spellings.slice(1), ...direct, ...again])];
}

/** Words that `key` is built from ("unputdownable" has no entry, "happiness" has "happy"). */
export function wordParts(key: string, language: WordLanguage): string[] {
  if (language === "bn") return [];
  const once = withEndings(key, ENGLISH_PARTS).filter((part) => part.length > 2);
  const twice = once.flatMap((part) => [
    ...withEndings(part, ENGLISH_ENDINGS),
    ...withEndings(part, ENGLISH_PARTS).filter((inner) => inner.length > 2),
  ]);
  return [...new Set([...once, ...twice])];
}

const ALPHABET = {
  en: [..."abcdefghijklmnopqrstuvwxyz"],
  bn: [..."অআইঈউঊঋএঐওঔকখগঘঙচছজঝঞটঠডঢণতথদধনপফবভমযরলশষসহড়ঢ়য়ৎংঃঁািীুূৃেৈোৌ্"],
};

/** Every word one typing mistake away. The likeliest mistakes come first. */
export function nearSpellings(key: string, language: WordLanguage): string[] {
  const letters = [...key];
  const near = new Set<string>();
  const add = (word: string[]) => near.add(word.join(""));
  for (let at = 0; at < letters.length - 1; at += 1) {
    const [a, b] = [letters[at], letters[at + 1]];
    add([...letters.slice(0, at), b, a, ...letters.slice(at + 2)]);
  }
  for (let at = letters.length - 1; at >= 0; at -= 1) {
    add([...letters.slice(0, at), ...letters.slice(at + 1)]);
  }
  for (let at = letters.length; at > 0; at -= 1) {
    for (const letter of ALPHABET[language]) {
      add([...letters.slice(0, at), letter, ...letters.slice(at)]);
      if (at < letters.length) add([...letters.slice(0, at), letter, ...letters.slice(at + 1)]);
    }
  }
  near.delete(key);
  return [...near];
}
