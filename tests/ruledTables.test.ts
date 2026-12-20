import { describe, expect, it } from "vitest";
import { joinBanglaPieces } from "../src/lib/convert/banglaPieces";
import { blocksToDocx, docxToBlocks } from "../src/lib/convert/basicOffice";
import { flattenFractions } from "../src/lib/convert/pageFigures";
import { findGrids } from "../src/lib/convert/ruledTables";
import type { Segment } from "../src/lib/convert/ruledTables";
import { gridLine, isBrokenWord, pageBlocks } from "../src/lib/convert/textLayout";
import { selectPages } from "../src/lib/pdf/pdfOperations";
import { PDFDocument } from "pdf-lib";

const across = (at: number, from = 0, to = 200): Segment => ({ across: true, at, from, to });
const down = (at: number, from = 0, to = 60): Segment => ({ across: false, at, from, to });
const piece = (text: string, x: number, y: number, width = 20) => ({ text, x, y, width, size: 10 });
const page = { width: 600, height: 800 };

describe("tables drawn with lines", () => {
  it("finds rows, columns and merged cells", () => {
    const { grids, rest } = findGrids(
      // The bottom row has no line between its two cells.
      [across(60), across(30), across(0), down(0), down(100, 30, 60), down(200)],
      [
        piece("Name", 5, 40),
        piece("Price", 105, 40),
        piece("Total", 5, 10),
        piece("After", 5, -40),
      ],
      page,
    );
    expect(grids).toHaveLength(1);
    expect(rest.map(({ text }) => text)).toEqual(["After"]);
    expect(grids[0].cells.find((cell) => cell.row === 1)).toMatchObject({ colSpan: 2 });
    expect(gridLine(grids[0]).rows).toEqual([
      ["Name", "Price"],
      ["Total", ""],
    ]);
  });

  it("joins words that a narrow cell broke", () => {
    expect(isBrokenWord("1,20", "0")).toBe(true);
    expect(isBrokenWord("Desig", "n")).toBe(true);
    expect(isBrokenWord("Short text", "a")).toBe(false);
    expect(isBrokenWord("Two", "Words")).toBe(false);
  });

  it("keeps tables in a Word file made without the converter", async () => {
    const rows = [
      ["নাম", "মূল্য"],
      ["কলম", "১০"],
    ];
    const bytes = await blocksToDocx([{ text: "", level: 0, rows }]);
    const text = (await docxToBlocks(bytes)).map((block) => block.text).join(" ");
    for (const cell of rows.flat()) expect(text).toContain(cell);
  });
});

describe("text of a page", () => {
  it("keeps widely spaced Bangla lines in one paragraph", () => {
    const line = (text: string, y: number) => ({
      pieces: [{ text, x: 50, y, width: 500, size: 13 }],
      y,
      size: 13,
      x: 50,
    });
    expect(
      pageBlocks([line("আমি এত নীচাশয়", 670), line("প্রাণের বিনাশের", 647)], 13),
    ).toHaveLength(1);
  });

  it("writes a small fraction on one line", () => {
    const bar = { x: 50, y: 103, width: 10, height: 0.5 };
    const { pieces, bars } = flattenFractions(
      [
        { text: "by", x: 20, y: 100, width: 12, size: 10, math: false },
        { text: "1", x: 53, y: 105, width: 4, size: 7, math: true },
        { text: "2", x: 53, y: 96, width: 4, size: 7, math: true },
      ],
      [bar],
    );
    expect(bars).toHaveLength(0);
    expect(pieces.map(({ text }) => text).join(" ")).toContain("1/2");
  });

  it("puts spaces in Bangla text only where the page draws them", () => {
    const joined = joinBanglaPieces(
      [
        { text: "ত এ", x: 167, y: 10, width: 11, size: 13 },
        { text: "কটি", x: 195, y: 10, width: 18, size: 13 },
        { text: "জিনিস", x: 217, y: 10, width: 30, size: 13 },
      ],
      {
        spaces: [
          [187, 10, 190],
          [213, 10, 216],
        ],
        runs: [],
      },
      () => true,
    );
    expect(joined.map(({ text }) => text)).toEqual(["ত একটি জিনিস"]);
  });
});

describe("converting some pages", () => {
  it("keeps only the chosen pages", async () => {
    const source = await PDFDocument.create();
    for (let index = 1; index <= 5; index += 1) source.addPage([100 * index, 500]);
    const chosen = await PDFDocument.load(await selectPages(await source.save(), "2-3, 5"));
    expect(chosen.getPages().map((each) => each.getWidth())).toEqual([200, 300, 500]);
  });
});
