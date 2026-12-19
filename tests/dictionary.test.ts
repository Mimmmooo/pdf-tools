import { gzipSync, gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { Dictionary } from "../src/lib/dictionary/entries";
import type { Entry, WordLanguage } from "../src/lib/dictionary/entries";
import { canLookUp, lookUp } from "../src/lib/dictionary/lookup";
import { baseForms, cleanSelection, wordKey } from "../src/lib/dictionary/wordForms";

/** A dictionary of these words in blocks of two, like the files `build-dictionary.py` makes. */
function makeDictionary(words: Record<WordLanguage, Entry[]>) {
  const files = new Map<string, Buffer>();
  const reads: string[] = [];
  for (const language of ["en", "bn"] as const) {
    const entries = [...words[language]].sort((a, b) => (a.k < b.k ? -1 : 1));
    const index: Array<[string, number, number]> = [];
    let data = Buffer.alloc(0);
    for (let at = 0; at < entries.length; at += 2) {
      const block = gzipSync(JSON.stringify(entries.slice(at, at + 2)));
      index.push([entries[at].k, data.length, block.length]);
      data = Buffer.concat([data, block]);
    }
    files.set(`${language}.dict`, data);
    files.set(`${language}.index`, gzipSync(JSON.stringify(index)));
  }
  const dictionary = new Dictionary(async (file, offset, length) => {
    reads.push(file);
    const data = files.get(file);
    if (!data) throw new Error("missing");
    return gunzipSync(data.subarray(offset, length === undefined ? undefined : offset + length));
  });
  return { dictionary, reads };
}

const word = (k: string, more: Partial<Entry> = {}): Entry => ({
  k,
  s: [{ p: "noun", e: `meaning of ${k}` }],
  ...more,
});

const { dictionary, reads } = makeDictionary({
  en: [
    ..."run big make happy study city stop account take give someone up well known house light"
      .split(" ")
      .map((k) => word(k)),
    word("go"),
    { k: "went", f: ["go"] },
    word("take into account"),
    word("give up"),
    word("lose one's temper"),
    word("light house"),
    word("unhappy", { b: ["অসুখী"] }),
    word("environment"),
  ],
  bn: [word("বই"), word("প্রতিদিন"), word("মানুষ"), word("করা")],
});
const keys = async (text: string) =>
  (await lookUp(dictionary, text)).found.map((found) => found.entries.map((entry) => entry.k));

describe("dictionary files", () => {
  it("finds every entry and nothing else", async () => {
    for (const key of ["account", "big", "unhappy", "well", "went"]) {
      expect((await dictionary.find("en", key))?.k).toBe(key);
    }
    expect(await dictionary.find("en", "aaa")).toBeUndefined();
    expect(await dictionary.find("en", "zzz")).toBeUndefined();
    expect(await dictionary.find("en", "bigger")).toBeUndefined();
    expect((await dictionary.find("bn", "বই"))?.k).toBe("বই");
  });

  it("reads a block once, and reads it again after a failure", async () => {
    const before = reads.length;
    await dictionary.find("en", "big");
    expect(reads.length).toBe(before);

    let fail = true;
    const flaky = new Dictionary(async () => {
      if (fail) throw new Error("busy");
      return gunzipSync(gzipSync("[]"));
    });
    await expect(flaky.find("en", "a")).rejects.toThrow("busy");
    fail = false;
    expect(await flaky.find("en", "a")).toBeUndefined();
  });
});

describe("selected text", () => {
  it("is cleaned up", () => {
    expect(cleanSelection("  “Environ-\nment,” ")).toBe("Environment");
    expect(cleanSelection("de\ufb01ne\n the")).toBe("define the");
    expect(cleanSelection("বাংলাদেশ।")).toBe("বাংলাদেশ");
    expect(cleanSelection("(িক)")).toBe("কি");
    expect(wordKey("Café’s")).toBe("cafe's");
  });

  it("is looked up when it has words and is not a whole page", () => {
    expect(canLookUp("word")).toBe(true);
    expect(canLookUp("12.5 %")).toBe(false);
    expect(canLookUp("word ".repeat(60))).toBe(false);
  });
});

describe("looking up words", () => {
  it("finds regular and irregular forms", async () => {
    expect(await keys("Running")).toEqual([["run"]]);
    expect(await keys("bigger")).toEqual([["big"]]);
    expect(await keys("cities")).toEqual([["city"]]);
    expect(await keys("studied")).toEqual([["study"]]);
    expect(await keys("making")).toEqual([["make"]]);
    expect(await keys("house’s")).toEqual([["house"]]);
    expect(await keys("went")).toEqual([["go"]]);
    expect(baseForms("stopped", "en")).toContain("stop");
  });

  it("finds Bangla words with endings", async () => {
    expect(await keys("বইগুলোতে")).toEqual([["বই"]]);
    expect(await keys("মানুষের")).toEqual([["মানুষ"]]);
    expect(await keys("মানুষকেও")).toEqual([["মানুষ"]]);
  });

  it("finds Bangla words that a PDF has out of order or in pieces", async () => {
    expect(await keys("প্রিতিদন")).toEqual([["প্রতিদিন"]]);
    const pieces = await lookUp(dictionary, "প্র িতিদন");
    expect(pieces).toMatchObject({ text: "প্রতিদিন", missing: [] });
    expect(await keys("প্র িতিদন বই")).toEqual([["প্রতিদিন"], ["বই"]]);
  });

  it("falls back to the word inside, then to the closest spelling", async () => {
    const part = await lookUp(dictionary, "happiness");
    expect(part.found[0]).toMatchObject({ relation: "part", entries: [{ k: "happy" }] });
    const near = await lookUp(dictionary, "enviroment");
    expect(near.found[0]).toMatchObject({ relation: "spelling", entries: [{ k: "environment" }] });
    expect(await lookUp(dictionary, "Karim")).toMatchObject({ found: [], missing: ["Karim"] });
  });

  it("finds phrases in the form they are written in", async () => {
    expect(await keys("taking into account")).toEqual([["take into account"]]);
    expect(await keys("gave up")).toEqual([["give up"]]);
    expect(await keys("lost his temper")).toEqual([["lose one's temper"]]);
  });

  it("takes longer text apart into phrases and words, each once", async () => {
    const result = await lookUp(dictionary, "She gave up, a big City; the big house of Rahim");
    const found = result.found.map(({ entries }) => entries[0].k);
    expect(found).toEqual(["give up", "big", "city", "house"]);
    expect(result.missing).toContain("Rahim");
  });
});
