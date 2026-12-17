import { describe, expect, it } from "vitest";
import { buildPageIndex, matchBoxes, queryPattern, searchPage } from "../src/lib/textSearch";
import type { SearchTextItem } from "../src/lib/textSearch";

const item = (str: string, x: number, y: number, hasEOL = false, size = 10): SearchTextItem => ({
  str,
  transform: [size, 0, 0, size, x, y],
  // Every character is 5 points wide.
  width: str.length * 5,
  height: size,
  hasEOL,
});

const items = [
  item("Data visualization", 50, 700),
  item("is fun", 150, 700, true),
  item("Second line about", 50, 680),
  item("data", 140, 680, true),
  item("Third LINE", 50, 660, true),
];

describe("buildPageIndex", () => {
  it("joins items with spaces at gaps and line breaks at line ends", () => {
    const index = buildPageIndex(items);
    expect(index.text).toBe("Data visualization is fun\nSecond line about data\nThird LINE\n");
    expect(index.lineStarts).toEqual([0, 26, 49, 60]);
  });

  it("does not add a space between touching items", () => {
    const index = buildPageIndex([item("Hel", 0, 0), item("lo", 15, 0)]);
    expect(index.text).toBe("Hello");
  });
});

describe("queryPattern", () => {
  it("ignores case and lets spaces match any whitespace", () => {
    const pattern = queryPattern("about   data")!;
    expect("ABOUT\ndata".match(pattern)?.[0]).toBe("ABOUT\ndata");
    expect(queryPattern("   ")).toBeNull();
  });

  it("treats special characters literally", () => {
    expect("cost (USD)".match(queryPattern("(usd)")!)?.[0]).toBe("(USD)");
  });
});

describe("searchPage", () => {
  const index = buildPageIndex(items);

  it("finds every match with its line and context", () => {
    const hits = searchPage(index, "data", 4);
    expect(hits).toHaveLength(2);
    expect(hits[0]).toMatchObject({
      page: 4,
      line: 1,
      match: "Data",
      before: "",
      after: " visualization is fun",
    });
    expect(hits[1]).toMatchObject({ line: 2, match: "data", before: "Second line about " });
  });

  it("matches across items and line breaks", () => {
    const hits = searchPage(index, "about data third", 1);
    expect(hits).toHaveLength(1);
    expect(hits[0].match).toBe("about data Third");
    expect(hits[0].boxes).toHaveLength(3);
  });

  it("returns nothing for an empty query or no match", () => {
    expect(searchPage(index, "", 1)).toEqual([]);
    expect(searchPage(index, "missing", 1)).toEqual([]);
  });
});

describe("matchBoxes", () => {
  it("covers just the matched characters of an item", () => {
    const index = buildPageIndex([item("Hello world", 100, 500)]);
    const [box] = matchBoxes(index, 6, 11);
    expect(box[0]).toBe(130);
    expect(box[2]).toBe(155);
    expect(box[1]).toBeLessThan(500);
    expect(box[3]).toBeGreaterThan(500);
  });
});
