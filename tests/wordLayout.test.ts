import { describe, expect, it } from "vitest";
import {
  buildBlocks,
  buildWordHtml,
  cleanFontName,
  estimateMargins,
  isBoldName,
  isItalicName,
  lineRuns,
} from "../src/lib/convert/wordLayout";
import type { PageContent, StyledPiece } from "../src/lib/convert/wordLayout";

const piece = (
  text: string,
  x: number,
  y: number,
  options: Partial<StyledPiece> = {},
): StyledPiece => ({
  text,
  x,
  y,
  size: 12,
  width: text.length * 6,
  font: "Times New Roman",
  bold: false,
  italic: false,
  ...options,
});

const page: PageContent = {
  width: 612,
  height: 792,
  images: [],
  pieces: [
    piece("Report title", 270, 720, { size: 24, bold: true, font: "Arial", color: "#1f3864" }),
    piece("This paragraph is long enough to reach the right margin of the page and", 72, 680, {
      width: 468,
    }),
    piece("wraps onto a second line.", 72, 666),
    piece("\uf0b7", 90, 640, { font: "Open Symbol", width: 5 }),
    piece("First point", 102, 640),
    piece("\uf0b7", 90, 626, { font: "Open Symbol", width: 5 }),
    piece("Second point", 102, 626),
    piece("Quarter", 72, 590, { bold: true }),
    piece("Users", 140, 590, { bold: true }),
    piece("Q1", 72, 576),
    piece("1,200", 140, 576),
    piece("Q2", 72, 562),
    piece("2,350", 140, 562),
  ],
};

describe("PDF to Word layout", () => {
  it("cleans font names and reads their style", () => {
    expect(cleanFontName("ABCDEF+TimesNewRomanPS-BoldMT", "serif")).toBe("Times New Roman");
    expect(cleanFontName("BAAAAA+LiberationSans-Bold", "sans")).toBe("Liberation Sans");
    expect(cleanFontName("ArialMT", "sans")).toBe("Arial");
    expect(cleanFontName(undefined, "mono")).toBe("Courier New");
    expect(isBoldName("Calibri-Bold")).toBe(true);
    expect(isItalicName("Georgia-Italic")).toBe(true);
    expect(isBoldName("Calibri")).toBe(false);
  });

  it("joins pieces into styled runs", () => {
    const runs = lineRuns([
      piece("Plain", 72, 700),
      piece("bold", 110, 700, { bold: true }),
      piece("text", 140, 700, { bold: true }),
    ]);
    expect(runs.map((run) => [run.text, run.bold])).toEqual([
      ["Plain", false],
      [" bold text", true],
    ]);
  });

  it("finds headings, paragraphs, lists and tables", () => {
    const margins = estimateMargins([page]);
    const blocks = buildBlocks(page, margins, 12);
    expect(blocks.map((block) => block.kind)).toEqual([
      "paragraph",
      "paragraph",
      "paragraph",
      "paragraph",
      "table",
    ]);
    const [title, body, first, second, table] = blocks;
    expect(title.kind === "paragraph" && title.heading).toBe(1);
    expect(title.kind === "paragraph" && title.align).toBe("center");
    expect(body.kind === "paragraph" && body.runs.map((run) => run.text).join("")).toBe(
      "This paragraph is long enough to reach the right margin of the page and wraps onto a second line.",
    );
    expect(first.kind === "paragraph" && first.list).toBe("bullet");
    expect(second.kind === "paragraph" && second.runs[0].text).toBe("Second point");
    expect(table.kind === "table" && table.rows.length).toBe(3);
    expect(
      table.kind === "table" && table.rows[0].map((cell) => cell.map((run) => run.text).join("")),
    ).toEqual(["Quarter", "Users"]);
  });

  it("writes HTML that LibreOffice can open as a Word document", () => {
    const html = buildWordHtml([page, { ...page }], "Report <draft>");
    expect(html).toContain("<title>Report &lt;draft&gt;</title>");
    expect(html).toContain("<h1");
    expect(html).toContain("color:#1f3864");
    expect(html).toContain("<ul");
    expect(html).toContain("<table");
    expect(html).toContain("page-break-before:always");
    expect(html).not.toContain("Open Symbol");
  });
});
