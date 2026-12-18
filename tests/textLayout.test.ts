import { describe, expect, it } from "vitest";
import {
  groupLines,
  headingLevel,
  lineText,
  toHtml,
  toMarkdown,
  toPlainText,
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

  it("keeps a big word, superscripts and subscripts on their line", () => {
    const lines = groupLines([
      piece("Plain", 72, 620, 11, 30),
      piece("big", 104, 620, 20, 24),
      piece("H", 130, 620, 11, 8),
      piece("2", 138, 619, 6.4, 3),
      piece("O and x", 141, 620, 11, 34),
      piece("2", 175, 624.8, 6.4, 3),
    ]);
    expect(lines).toHaveLength(1);
    expect(lines[0].size).toBe(11);
    expect(lineText(lines[0])).toBe("Plain big H2O and x2");
  });

  it("writes lists, symbol-font bullets and tables", () => {
    const bullet = (y: number, x: number, text: string) => [
      piece("\uf0b7", x, y, 11, 4.5),
      piece(" ", x + 4.5, y, 11, 13.5),
      piece(text, x + 18, y, 11),
    ];
    const cell = (y: number, cells: string[]) =>
      cells.flatMap((text, column) => (text ? [piece(text, 72 + column * 108, y, 11, 40)] : []));
    const pages = [
      groupLines([
        ...bullet(700, 72, "First bullet"),
        ...bullet(684, 72, "Second bullet"),
        ...bullet(668, 90, "Nested bullet"),
        piece("1.", 72, 640, 11, 8),
        piece("Step one", 90, 640, 11),
        piece("2.", 72, 624, 11, 8),
        piece("Step two", 90, 624, 11),
        ...cell(590, ["Item", "Qty", "Note"]),
        ...cell(576, ["Apple", "10", "fresh"]),
        ...cell(562, ["Pear", "", "a long"]),
        ...cell(548, ["", "", "note"]),
      ]),
    ];
    const markdown = toMarkdown(pages);
    expect(markdown).toContain("- First bullet\n- Second bullet\n  - Nested bullet");
    expect(markdown).toContain("1. Step one\n2. Step two");
    expect(markdown).toContain(
      "| Item | Qty | Note |\n| --- | --- | --- |\n| Apple | 10 | fresh |\n| Pear |  | a long note |",
    );
    expect(toPlainText(pages)).toContain("• First bullet\n");
    const html = toHtml(pages, "Lists");
    expect(html).toContain(
      "<ul><li>First bullet</li><li>Second bullet<ul><li>Nested bullet</li></ul></li></ul>",
    );
    expect(html).toContain("<thead><tr><th>Item</th><th>Qty</th><th>Note</th></tr></thead>");
  });

  it("leaves out running headers and footers", () => {
    const sheet = (number: number, text: string) =>
      groupLines([
        piece("Annual report", 72, 780, 9),
        piece(text, 72, 700),
        piece(`Page ${number}`, 72, 40, 9),
      ]);
    const markdown = toMarkdown([
      sheet(1, "The first page of the report."),
      sheet(2, "The second page of the report."),
      sheet(3, "The third page of the report."),
    ]);
    expect(markdown).not.toContain("Annual report");
    expect(markdown).not.toContain("Page");
    expect(markdown).toBe(
      "The first page of the report.\n\n---\n\nThe second page of the report.\n\n---\n\nThe third page of the report.\n",
    );
  });
});
