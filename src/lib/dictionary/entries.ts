import { invoke } from "@tauri-apps/api/core";
import { isDesktop } from "../platform";

/**
 * The built-in dictionary: one file per language of the words in it, made by
 * `scripts/build-dictionary.py`. Entries are sorted by key and packed in small blocks; the index
 * has the first key of every block, so a lookup reads only the blocks it needs.
 */
export type WordLanguage = "en" | "bn";

/** One meaning of a word. */
export interface Sense {
  /** Part of speech, such as "noun". */
  p: string;
  /** The meaning in English. */
  e?: string;
  /** The meaning in Bangla. */
  b?: string;
  /** An example sentence, in the language of the word. */
  x?: string;
  /** The Bangla meaning was translated by a computer. */
  m?: 1;
}

export interface Entry {
  /** What lookups compare: see `wordKey`. */
  k: string;
  /** How the word is written, when that is not the key. */
  w?: string;
  /** Pronunciation in IPA. */
  i?: string;
  /** Bangla words for an English word, the most usual first. */
  b?: string[];
  /** The Bangla words were translated by a computer. */
  m?: 1;
  /** Words with the same meaning, in the language of the word. */
  y?: string[];
  /** Meanings, the most usual first. */
  s?: Sense[];
  /** Keys of the words this is a form of ("went" → "go"). */
  f?: string[];
}

/** First key, offset and length in bytes of every block. */
export type BlockIndex = Array<[first: string, offset: number, length: number]>;

/** Reads part of a dictionary file and unpacks it; the whole file without `length`. */
export type ReadBlock = (file: string, offset: number, length?: number) => Promise<Uint8Array>;

/** Blocks kept in memory: enough for a page of words, about 2 MB. */
const KEEP_BLOCKS = 40;

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export class Dictionary {
  private indexes = new Map<WordLanguage, Promise<BlockIndex>>();
  private blocks = new Map<string, Promise<Entry[]>>();

  constructor(private read: ReadBlock) {}

  /** The entry with this key. */
  async find(language: WordLanguage, key: string): Promise<Entry | undefined> {
    if (!key) return undefined;
    const index = await this.index(language);
    let low = 0;
    let high = index.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (compare(index[middle][0], key) <= 0) low = middle;
      else high = middle - 1;
    }
    if (high < 0 || compare(index[low][0], key) > 0) return undefined;
    const entries = await this.block(language, index[low]);
    let from = 0;
    let to = entries.length - 1;
    while (from <= to) {
      const middle = (from + to) >> 1;
      const order = compare(entries[middle].k, key);
      if (order === 0) return entries[middle];
      if (order < 0) from = middle + 1;
      else to = middle - 1;
    }
    return undefined;
  }

  private index(language: WordLanguage): Promise<BlockIndex> {
    return remember(this.indexes, language, async () =>
      parse(await this.read(`${language}.index`, 0)),
    );
  }

  private block(language: WordLanguage, [, offset, length]: BlockIndex[number]) {
    const id = `${language}${offset}`;
    const block = remember(this.blocks, id, async () =>
      parse<Entry[]>(await this.read(`${language}.dict`, offset, length)),
    );
    // Used last, so dropped last.
    this.blocks.delete(id);
    this.blocks.set(id, block);
    for (const oldest of this.blocks.keys()) {
      if (this.blocks.size <= KEEP_BLOCKS) break;
      this.blocks.delete(oldest);
    }
    return block;
  }
}

const parse = <T>(bytes: Uint8Array): T => JSON.parse(new TextDecoder().decode(bytes)) as T;

/** Like a cache lookup, but a failed read is forgotten so that the next one tries again. */
function remember<K, V>(cache: Map<K, Promise<V>>, key: K, load: () => Promise<V>): Promise<V> {
  const cached = cache.get(key);
  if (cached) return cached;
  const loading = load();
  cache.set(key, loading);
  loading.catch(() => cache.delete(key));
  return loading;
}

/** In the browser-only mode the development server hands out the files as they are. */
async function readInBrowser(file: string, offset: number, length?: number): Promise<Uint8Array> {
  const response = await fetch(`/src-tauri/dictionary/${file}`);
  if (!import.meta.env.DEV || !response.ok) {
    throw new Error("The dictionary works in the PDF Studio desktop app.");
  }
  const whole = await response.blob();
  const part = length === undefined ? whole : whole.slice(offset, offset + length);
  const unpacked = part.stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(unpacked).arrayBuffer());
}

/** The dictionary that comes with the app. */
export const dictionary = new Dictionary(async (file, offset, length) =>
  isDesktop()
    ? new Uint8Array(await invoke<ArrayBuffer>("read_dictionary", { file, offset, length }))
    : readInBrowser(file, offset, length),
);
