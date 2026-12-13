import { describe, expect, it } from "vitest";
import {
  groupLines,
  headingLevel,
  lineText,
  toCsv,
  toHtml,
  toMarkdown,
  toPlainText,
  toRows,
} from "../src/lib/convert/textLayout";
import type { TextPiece } from "../src/lib/convert/textLayout";

const piece = (text: string, x: number, y: number, size = 12, width?: number): TextPiece => ({
  text,
  x,
  y,
  size,
  width: width ?? text.length * size * 0.5,
});

const page = [
  piece("Annual report", 72, 740, 24),
  piece("Revenue", 72, 700),
  piece("grew", 125, 700.4),
  piece("by 12%.", 156, 700),
  piece("It was a good year.", 72, 686),
  piece("• First point", 72, 650),
  piece("• Second point", 72, 636),
];

describe("text layout", () => {
  it("groups pieces into lines from top to bottom", () => {
    const lines = groupLines([...page].reverse());
    expect(lines.map(lineText)).toEqual([
      "Annual report",
      "Revenue grew by 12%.",
      "It was a good year.",
      "• First point",
      "• Second point",
    ]);
  });

  it("detects headings relative to body text", () => {
    expect(headingLevel(24, 12)).toBe(1);
    expect(headingLevel(16, 12)).toBe(2);
    expect(headingLevel(12, 12)).toBe(0);
  });

  it("writes plain text, Markdown and HTML", () => {
    const pages = [groupLines(page)];
    expect(toPlainText(pages)).toContain("Revenue grew by 12%.\nIt was a good year.");
    const markdown = toMarkdown(pages);
    expect(markdown).toContain("# Annual report");
    expect(markdown).toContain("Revenue grew by 12%. It was a good year.");
    expect(markdown).toContain("- First point\n- Second point");
    const html = toHtml(pages, "Report <1>");
    expect(html).toContain("<title>Report &lt;1&gt;</title>");
    expect(html).toContain("<h1>Annual report</h1>");
  });

  it("splits widely spaced text into table cells", () => {
    const table = [
      piece("Item", 72, 700),
      piece("Qty", 250, 700),
      piece("Price", 400, 700),
      piece("Blue pen", 72, 684),
      piece("3", 250, 684),
      piece("=SUM(A1)", 400, 684),
    ];
    const rows = toRows([groupLines(table)]);
    expect(rows).toEqual([
      ["Item", "Qty", "Price"],
      ["Blue pen", "3", "=SUM(A1)"],
    ]);
    expect(toCsv(rows)).toBe("Item,Qty,Price\r\nBlue pen,3,'=SUM(A1)\r\n");
    expect(toCsv([["a,b", 'say "hi"']])).toBe('"a,b","say ""hi"""\r\n');
  });
});
