/**
 * Writing systems in text that the standard PDF fonts cannot draw, and the open fonts that come
 * with the app for them.
 */
import type { FontFamily } from "./annotations";

/** Bangla (Bengali script) letters, signs and digits. */
export const BENGALI = /[\u0980-\u09ff]/;

/** Scripts whose letters change shape and order when written (Bangla and other Indian scripts). */
export const NEEDS_SHAPING = /[\u0900-\u0dff]/;

/**
 * Characters that belong with the letter before them (vowel signs, joiners, the danda) and
 * spaces: they stay in the font of the text around them.
 */
export const JOINS_PREVIOUS = /^(?:\s|\u200c|\u200d|\u0964|\u0965|\p{M})$/u;

/** The bundled Bangla font for a standard family. */
export function bengaliFamily(font: FontFamily): string {
  return font === "serif" ? "Noto Serif Bengali" : "Noto Sans Bengali";
}

/** The bundled font for other letters (Greek, Cyrillic, Vietnamese…) of a standard family. */
export function unicodeFamily(font: FontFamily): string {
  if (font === "serif") return "Noto Serif";
  if (font === "mono") return "Noto Sans Mono";
  return "Noto Sans";
}

/** The bundled font with mathematical signs and letters. */
export const MATH_FAMILY = "Noto Sans Math";

/** Arrows, operators, technical signs and the slanted, bold and script letters of formulas. */
export const MATH =
  /[\u2070-\u209f\u2100-\u214f\u2190-\u23ff\u25a0-\u25ff\u27c0-\u27ef\u27f0-\u27ff\u2900-\u2bff\u{1d400}-\u{1d7ff}]/u;

/** Whether text has letters beyond those of the standard PDF fonts (Western European). */
export function hasWideLetters(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code > 0xff && !BENGALI.test(char) && !WINDOWS_EXTRAS.has(code)) return true;
  }
  return false;
}

/** Characters above U+00FF that the standard fonts have (Windows-1252 punctuation and signs). */
const WINDOWS_EXTRAS = new Set(
  [..."€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ"].map((char) => char.codePointAt(0) ?? 0),
);

/**
 * The bundled fonts that writing `text` in a standard family may need: a Bangla font for Bangla
 * and a wide Unicode font for other letters.
 */
export function fallbackFamilies(text: string, font: FontFamily): string[] {
  const families: string[] = [];
  if (BENGALI.test(text)) families.push(bengaliFamily(font));
  if (hasWideLetters(text)) families.push(unicodeFamily(font));
  if (MATH.test(text)) families.push(MATH_FAMILY);
  return families;
}

/** A Bangla consonant (with its nukta), possibly joined to more with the virama (্). */
const CLUSTER = "[\\u0995-\\u09b9\\u09dc-\\u09df\\u09f0\\u09f1]\\u09bc?";
const CONSONANT_CLUSTER = `${CLUSTER}(?:\\u09cd\\u200d?${CLUSTER})*`;

/**
 * A vowel sign written before its letters (ি ে ৈ) where it cannot be in typed text: at the
 * start, or after anything but a letter. Some programs write Bangla into PDFs in the order it is
 * drawn, so "কি" comes out as "িক".
 */
const LETTER_OR_JOIN = "(?:[\\u0995-\\u09b9\\u09dc-\\u09df\\u09f0\\u09f1]|\\u09bc|\\u09cd|\\u200d)";
const DRAWN_FIRST = new RegExp(
  `(^|(?!${LETTER_OR_JOIN})[\\s\\S])(\\u09bf|\\u09c7|\\u09c8)(${CONSONANT_CLUSTER})`,
  "gu",
);

/**
 * Put Bangla read from a PDF back in typing order: vowel signs drawn before their letters move
 * after them (িক → কি, েকা → কো). Text already in typing order is returned unchanged.
 */
export function banglaInTypingOrder(text: string): string {
  if (!/\u09bf|\u09c7|\u09c8/.test(text)) return text;
  // "িলিখ": once the first sign has moved (লিিখ), the second one stands after a sign.
  let result = text;
  for (let pass = 0; pass < 8; pass++) {
    const next = result.replace(DRAWN_FIRST, "$1$3$2");
    if (next === result) break;
    result = next;
  }
  return result === text ? text : result.normalize("NFC");
}

/**
 * A Bangla word read as if every ি, ে and ৈ was drawn before its letters. For words where nothing
 * shows that they are out of order: "প্রেত্যক" may be প্রত্যেক.
 */
export function banglaFromDrawingOrder(word: string): string {
  return word
    .replace(
      /([\u09bf\u09c7\u09c8])((?:[\u0995-\u09b9\u09dc-\u09df]\u09bc?\u09cd)*[\u0995-\u09b9\u09dc-\u09df]\u09bc?)/g,
      "$2$1",
    )
    .normalize("NFC");
}
