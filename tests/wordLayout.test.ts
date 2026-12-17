import { describe, expect, it } from "vitest";
import {
  buildBlocks,
  documentBackground,
  pageBackground,
  shadeAt,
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
    expect(cleanFontName("BAAAAA+LiberationSans-Bold", "sans")).toBe("Arial");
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

describe("page colours and shaded boxes", () => {
  const styled = (text: string, x: number, y: number, size = 12): StyledPiece => ({
    text,
    x,
    y,
    width: text.length * size * 0.5,
    size,
    font: "Arial",
    bold: false,
    italic: false,
  });
  const slide: PageContent = {
    width: 720,
    height: 405,
    images: [],
    fills: [
      { x: 0, y: 0, width: 720, height: 405, color: "#f4d6d4" },
      { x: 40, y: 90, width: 400, height: 80, color: "#dbeafe" },
    ],
    pieces: [
      {
        ...styled("Inside the box, first line of a paragraph that runs long", 60, 150),
        width: 600,
      },
      styled("and its second line", 60, 132),
      styled("Outside the box", 60, 300),
    ],
  };

  it("finds the page background and the box behind text", () => {
    expect(pageBackground(slide)).toBe("#f4d6d4");
    expect(shadeAt(slide, 61, 150)).toBe("#dbeafe");
    expect(shadeAt(slide, 61, 300)).toBeUndefined();
  });

  it("ignores white backgrounds and uses a colour most pages share", () => {
    expect(
      pageBackground({
        ...slide,
        fills: [{ x: 0, y: 0, width: 720, height: 405, color: "#ffffff" }],
      }),
    ).toBeUndefined();
    const plain: PageContent = { ...slide, fills: [] };
    expect(documentBackground([slide, slide, plain])).toBe("#f4d6d4");
    expect(documentBackground([slide, plain, plain])).toBeUndefined();
  });

  it("shades paragraphs and keeps their line spacing in the Word HTML", () => {
    const margins = estimateMargins([slide]);
    const blocks = buildBlocks(slide, margins, 12);
    const boxed = blocks.find(
      (block) => block.kind === "paragraph" && block.runs[0]?.text.startsWith("Inside"),
    );
    expect(boxed).toMatchObject({ shade: "#dbeafe" });
    expect(boxed && boxed.kind === "paragraph" ? boxed.lineHeight : 0).toBeCloseTo(1.5);
    const html = buildWordHtml([slide], "Slides");
    expect(html).toContain("background-color:#dbeafe");
    expect(html).toContain("line-height:130%");
  });
});

describe("underlined runs", () => {
  it("writes underline and strikethrough into the Word HTML", () => {
    const page: PageContent = {
      width: 595,
      height: 842,
      images: [],
      pieces: [
        piece("Plain", 72, 700, { width: 30 }),
        piece("linked", 106, 700, { width: 34, underline: true }),
        piece("gone", 144, 700, { width: 24, strike: true }),
      ],
    };
    const html = buildWordHtml([page], "Test");
    expect(html).toContain("<u>linked</u>");
    expect(html).toContain("<s>gone</s>");
  });
});
