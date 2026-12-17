import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  blocksToDocx,
  blocksToPdf,
  columnName,
  docxToBlocks,
  rowsToXlsx,
  textToBlocks,
} from "../src/lib/convert/basicOffice";

const part = async (bytes: Uint8Array, path: string) =>
  (await JSZip.loadAsync(bytes)).file(path)?.async("string");

const docx = async (body: string) => {
  const archive = new JSZip();
  archive.file("word/document.xml", `<w:document><w:body>${body}</w:body></w:document>`);
  return archive.generateAsync({ type: "uint8array" });
};

describe("basic Word documents", () => {
  it("reads back what it writes", async () => {
    const blocks = [
      { text: "Report <2026> & more", level: 1 },
      { text: "বাংলা লেখা", level: 0 },
      { text: "Second page", level: 2, newPage: true },
    ];
    const bytes = await blocksToDocx(blocks);
    expect(await docxToBlocks(bytes)).toEqual(blocks.map(({ text, level }) => ({ text, level })));
    expect(await part(bytes, "word/document.xml")).toContain("<w:pageBreakBefore/>");
  });

  it("reads lists, tabs, tables and page breaks, and text boxes only once", async () => {
    const run = (text: string) => `<w:r><w:t>${text}</w:t></w:r>`;
    const cell = (text: string) => `<w:tc><w:p>${run(text)}</w:p></w:tc>`;
    const bytes = await docx(
      `<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr>${run("a")}<w:r><w:tab/></w:r>${run("b &amp; &#233;")}</w:p>
       <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr>${run("item")}</w:p><w:p/>
       <w:tbl><w:tr>${cell("x")}${cell("y")}</w:tr></w:tbl>
       <w:p>${run("box")}<mc:Fallback>${run("box")}</mc:Fallback></w:p>
       <w:p><w:r><w:br w:type="page"/></w:r>${run("next")}</w:p>`,
    );
    expect(await docxToBlocks(bytes)).toEqual([
      { text: "a    b & é", level: 0 },
      { text: "• item", level: 0 },
      { text: "x  |  y", level: 0 },
      { text: "box", level: 0 },
      { text: "next", level: 0, newPage: true },
    ]);
  });

  it("explains files it cannot read", async () => {
    await expect(docxToBlocks(new Uint8Array([1, 2, 3]))).rejects.toThrow("could not be read");
  });
});

describe("basic spreadsheets", () => {
  it("names columns", () => {
    expect([0, 25, 26, 701, 702].map(columnName)).toEqual(["A", "Z", "AA", "ZZ", "AAA"]);
  });

  it("keeps numbers as numbers and everything else as text", async () => {
    const sheet = await part(
      await rowsToXlsx([["Item", "12.5", "007", "=1+1"], [], ["<b>"]]),
      "xl/worksheets/sheet1.xml",
    );
    expect(sheet).toContain('<c r="B1"><v>12.5</v></c>');
    expect(sheet).toContain('<c r="C1" t="inlineStr"><is><t xml:space="preserve">007</t>');
    expect(sheet).toContain(">=1+1</t>");
    expect(sheet).toContain('<c r="A3" t="inlineStr"><is><t xml:space="preserve">&lt;b&gt;</t>');
    expect(sheet).not.toContain("<f>");
  });
});

describe("basic PDFs", () => {
  it("wraps long text and continues on new pages", async () => {
    const long = `${"word ".repeat(3000)}${"x".repeat(500)}`;
    const pdf = await PDFDocument.load(await blocksToPdf([{ text: long, level: 0 }], "Long"));
    expect(pdf.getPageCount()).toBeGreaterThan(3);
    expect(pdf.getTitle()).toBe("Long");
  });

  it("accepts typical punctuation from Word", async () => {
    const text = "“Quotes” – it’s… 50 € • non‑breaking​";
    await expect(blocksToPdf([{ text, level: 1 }], "t")).resolves.toBeInstanceOf(Uint8Array);
  });

  it("refuses letters it cannot write instead of losing them", async () => {
    await expect(blocksToPdf([{ text: "বাংলা", level: 0 }], "t")).rejects.toThrow("LibreOffice");
    await expect(blocksToPdf([{ text: "  ", level: 0 }], "t")).rejects.toThrow("no text");
  });

  it("reads text files in common encodings", () => {
    expect(textToBlocks(new TextEncoder().encode("é\r\nb"))).toEqual([
      { text: "é", level: 0 },
      { text: "b", level: 0 },
    ]);
    expect(textToBlocks(new Uint8Array([0xe9]))[0].text).toBe("é");
    expect(textToBlocks(new Uint8Array([0xff, 0xfe, 0x41, 0x00]))[0].text).toBe("A");
  });
});
