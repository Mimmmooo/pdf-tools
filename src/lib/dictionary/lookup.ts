import { banglaFromDrawingOrder } from "../scripts";
import type { Dictionary, Entry, WordLanguage } from "./entries";
import {
  baseForms,
  cleanSelection,
  nearSpellings,
  wordKey,
  wordLanguage,
  wordParts,
} from "./wordForms";

/** A word or phrase that was found. */
export interface Found {
  /** The text it was found for. */
  text: string;
  language: WordLanguage;
  /** The word and, for a form such as "went", the words it comes from; the best one first. */
  entries: Entry[];
  /**
   * Why the entries are not for exactly this text: another word it is built from, or the closest
   * spelling.
   */
  relation?: "part" | "spelling";
}

export interface LookupResult {
  /** The selected text, cleaned up. */
  text: string;
  language: WordLanguage;
  /** One item for a word or a known phrase; several when the selection was taken apart. */
  found: Found[];
  /** Words without a meaning, usually names. */
  missing: string[];
}

/** Longer selections are for copying, not for looking up. */
export const MAX_SELECTION = 160;
const MAX_WORDS = 16;
/** The longest phrase looked for inside a selection. */
const MAX_PHRASE = 6;

const hasMeaning = (entry: Entry) => Boolean(entry.s?.length || entry.b?.length);

/** Whether the text can be looked up: words, not numbers or whole paragraphs. */
export function canLookUp(text: string): boolean {
  const clean = cleanSelection(text);
  return clean.length <= MAX_SELECTION && /\p{L}/u.test(clean);
}

/** The entry for a key with the entries of the words it is a form of. */
async function withBases(
  dictionary: Dictionary,
  language: WordLanguage,
  key: string,
): Promise<Entry[]> {
  const entry = await dictionary.find(language, key);
  if (!entry) return [];
  const bases = await Promise.all(
    // "was" is a form of "be"; that it is also the plural of "wa" helps nobody.
    (IRREGULAR[key] ?? entry.f ?? []).slice(0, 2).map((base) => dictionary.find(language, base)),
  );
  const found = bases.filter((base) => base !== undefined);
  // "went" is first of all a form of "go", but "left" and "children" say something themselves.
  const ownFirst = language === "bn" || Boolean(entry.b && !entry.m);
  return (ownFirst ? [entry, ...found] : [...found, entry]).filter(hasMeaning);
}

async function findFirst(
  dictionary: Dictionary,
  language: WordLanguage,
  keys: string[],
): Promise<Entry[]> {
  for (const key of keys) {
    const entries = await withBases(dictionary, language, key);
    if (entries.length > 0) return entries;
  }
  return [];
}

/** Ways a phrase may be listed: "taking its toll" as "take its toll" or "take one's toll". */
function phraseKeys(key: string, language: WordLanguage): string[] {
  const keys = [key];
  const words = key.split(" ");
  if (language === "bn") return [key, ...baseForms(key, language)];
  const plain = key.replace(/^(?:to|a|an|the) /, "");
  if (plain !== key) keys.push(plain);
  const general = (text: string) =>
    text
      .replace(/\b(?:my|your|his|her|its|our|their)\b/g, "one's")
      .replace(/\b(?:myself|yourself|himself|herself|itself|ourselves|themselves)\b/g, "oneself")
      .replace(/\b(?:me|him|them|us)\b/g, "someone");
  const from = plain.split(" ");
  const firsts = [from[0], ...baseForms(from[0], language), ...(IRREGULAR[from[0]] ?? [])];
  const last = from[from.length - 1];
  for (const first of firsts) {
    const phrase = [first, ...from.slice(1)].join(" ");
    keys.push(phrase, general(phrase));
  }
  for (const form of baseForms(last, language)) keys.push([...from.slice(0, -1), form].join(" "));
  if (words.length === 2) keys.push(words.join("-"), words.join(""));
  return [...new Set(keys)];
}

/** Irregular first words of common phrasal verbs and idioms. */
const IRREGULAR: Record<string, string[]> = {
  am: ["be"],
  are: ["be"],
  is: ["be"],
  was: ["be"],
  were: ["be"],
  been: ["be"],
  became: ["become"],
  began: ["begin"],
  begun: ["begin"],
  blew: ["blow"],
  blown: ["blow"],
  bore: ["bear"],
  broke: ["break"],
  broken: ["break"],
  brought: ["bring"],
  built: ["build"],
  burnt: ["burn"],
  came: ["come"],
  caught: ["catch"],
  did: ["do"],
  does: ["do"],
  done: ["do"],
  drawn: ["draw"],
  drew: ["draw"],
  driven: ["drive"],
  drove: ["drive"],
  dealt: ["deal"],
  fallen: ["fall"],
  fell: ["fall"],
  felt: ["feel"],
  fought: ["fight"],
  found: ["find"],
  gave: ["give"],
  given: ["give"],
  gone: ["go"],
  got: ["get"],
  gotten: ["get"],
  grew: ["grow"],
  grown: ["grow"],
  had: ["have"],
  has: ["have"],
  held: ["hold"],
  hung: ["hang"],
  kept: ["keep"],
  knew: ["know"],
  known: ["know"],
  laid: ["lay"],
  led: ["lead"],
  left: ["leave"],
  lost: ["lose"],
  made: ["make"],
  meant: ["mean"],
  met: ["meet"],
  paid: ["pay"],
  ran: ["run"],
  rose: ["rise"],
  said: ["say"],
  sat: ["sit"],
  saw: ["see"],
  seen: ["see"],
  sent: ["send"],
  shown: ["show"],
  slept: ["sleep"],
  sold: ["sell"],
  spoke: ["speak"],
  spoken: ["speak"],
  stood: ["stand"],
  stuck: ["stick"],
  struck: ["strike"],
  swept: ["sweep"],
  taken: ["take"],
  taught: ["teach"],
  thought: ["think"],
  threw: ["throw"],
  thrown: ["throw"],
  told: ["tell"],
  took: ["take"],
  went: ["go"],
  woke: ["wake"],
  won: ["win"],
  wore: ["wear"],
  worn: ["wear"],
  wrote: ["write"],
  written: ["write"],
};

/** Whether a word, or one it is a form of, is in the dictionary exactly as written. */
export async function isKnownWord(dictionary: Dictionary, text: string): Promise<boolean> {
  const word = cleanSelection(text);
  const language = wordLanguage(word);
  const key = wordKey(word);
  for (const form of [key, ...baseForms(key, language)]) {
    if (await dictionary.find(language, form)) return true;
  }
  return false;
}

/** One word, also when it is a form, a compound or misspelled. */
async function findWord(dictionary: Dictionary, text: string): Promise<Found | null> {
  const language = wordLanguage(text);
  const key = wordKey(text);
  const exact = await findFirst(dictionary, language, [key, ...baseForms(key, language)]);
  if (exact.length > 0) return { text, language, entries: exact };
  const reordered = language === "bn" ? banglaFromDrawingOrder(key) : key;
  if (reordered !== key) {
    const entries = await findFirst(dictionary, language, [
      reordered,
      ...baseForms(reordered, language),
    ]);
    if (entries.length > 0) return { text: reordered, language, entries };
  }
  const parts = await findFirst(dictionary, language, wordParts(key, language));
  if (parts.length > 0) return { text, language, entries: parts.slice(0, 1), relation: "part" };
  // Names are not misspelled words, and short words are close to too many others.
  const isName = /^\p{Lu}/u.test(text) && !/^\p{Lu}+$/u.test(text);
  if (isName || [...key].length < 5) return null;
  const near = await findFirst(dictionary, language, nearSpellings(key, language));
  return near.length > 0
    ? { text, language, entries: near.slice(0, 1), relation: "spelling" }
    : null;
}

/**
 * Look up selected text: as a whole when it is a word or a known phrase, otherwise the phrases
 * and words in it.
 */
export async function lookUp(dictionary: Dictionary, selection: string): Promise<LookupResult> {
  const text = cleanSelection(selection);
  const language = wordLanguage(text);
  const words = text.split(/[\s/]+/).filter((word) => /\p{L}/u.test(word));
  if (words.length <= 1) {
    const found = await findWord(dictionary, words[0] ?? text);
    if (found) return { text, language, found: [found], missing: [] };
    // "input-output", "know-how": the parts of a compound.
    const parts = text.split("-").filter((part) => part.length > 1);
    if (parts.length < 2) return { text, language, found: [], missing: text ? [text] : [] };
    words.splice(0, words.length, ...parts);
  } else {
    const entries = await findFirst(dictionary, language, phraseKeys(wordKey(text), language));
    if (entries.length > 0) {
      return { text, language, found: [{ text, language, entries }], missing: [] };
    }
  }

  const found: Found[] = [];
  const missing: string[] = [];
  const seen = new Set<string>();
  const list = words.slice(0, MAX_WORDS);
  for (let at = 0; at < list.length; ) {
    let used = 1;
    let item: Found | null = null;
    for (let count = Math.min(MAX_PHRASE, list.length - at); count > 1 && !item; count -= 1) {
      // A comma or full stop ends a phrase.
      if (list.slice(at, at + count - 1).some((word) => /[,.;:!?।)]$/u.test(word))) continue;
      const phrase = cleanSelection(list.slice(at, at + count).join(" "));
      const phraseLanguage = wordLanguage(phrase);
      const entries = await findFirst(
        dictionary,
        phraseLanguage,
        phraseKeys(wordKey(phrase), phraseLanguage).filter((key) => key.includes(" ")),
      );
      if (entries.length > 0) {
        item = { text: phrase, language: phraseLanguage, entries };
        used = count;
      }
    }
    const word = cleanSelection(list[at]);
    item ??= word ? await findWord(dictionary, word) : null;
    if (word && (!item || item.relation) && used === 1 && wordLanguage(word) === "bn") {
      const joined = await findJoined(dictionary, list.slice(at, at + 3));
      if (joined) {
        item = joined.found;
        used = joined.used;
      }
    }
    const id = item ? `${item.language}:${item.entries[0].k}` : `?${wordKey(word)}`;
    if (word && !seen.has(id)) {
      seen.add(id);
      if (item) found.push(item);
      else missing.push(word);
    }
    at += used;
  }
  const whole = found.length === 1 && missing.length === 0 && list.length === words.length;
  return { text: whole ? found[0].text : text, language, found, missing };
}

/**
 * A Bangla word that came out of the PDF in pieces, as in "প্র তিদিন": joined letters can leave a
 * gap that looks like a space.
 */
async function findJoined(
  dictionary: Dictionary,
  pieces: string[],
): Promise<{ found: Found; used: number } | null> {
  for (let used = 2; used <= pieces.length; used += 1) {
    const found = await findWord(dictionary, cleanSelection(pieces.slice(0, used).join("")));
    if (found && !found.relation) return { found, used };
  }
  return null;
}
