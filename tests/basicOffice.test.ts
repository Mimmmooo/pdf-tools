import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  blocksToDocx,
  blocksToOdt,
  blocksToPdf,
  docxToBlocks,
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

describe("basic OpenDocument files", () => {
  it("writes headings, paragraphs and page breaks into a valid .odt", async () => {
    const bytes = await blocksToOdt([
      { text: "Report <2026> & more", level: 1 },
      { text: "বাংলা লেখা", level: 0 },
      { text: "Second page", level: 2, newPage: true },
    ]);
    const archive = await JSZip.loadAsync(bytes);
    // The type marker is the first file, stored uncompressed.
    expect(Object.keys(archive.files)[0]).toBe("mimetype");
    expect(new TextDecoder().decode(bytes.subarray(30, 38))).toBe("mimetype");
    expect(await archive.file("mimetype")!.async("string")).toBe(
      "application/vnd.oasis.opendocument.text",
    );
    const content = await part(bytes, "content.xml");
    expect(content).toContain(
      '<text:h text:style-name="Heading_1" text:outline-level="1">Report &lt;2026&gt; &amp; more</text:h>',
    );
    expect(content).toContain('<text:p text:style-name="Body">বাংলা লেখা</text:p>');
    expect(content).toContain('text:style-name="Heading_2_Break" text:outline-level="2"');
    expect(content).toContain('style:name="Heading_2_Break"');
    expect(await part(bytes, "META-INF/manifest.xml")).toContain(
      'manifest:full-path="content.xml"',
    );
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
