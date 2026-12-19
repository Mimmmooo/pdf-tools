/**
 * Simple Office conversions that need no LibreOffice. They keep the words, not the design: for
 * fonts, pictures and layout the app uses LibreOffice.
 */
import JSZip from "jszip";
import { PDFDocument, StandardFonts } from "pdf-lib";
import type { PDFFont } from "pdf-lib";
import { PAGE_SIZES } from "./imagesToPdf";
import type { TextBlock } from "./textLayout";

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const WORD = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

/** Text for XML, without the control characters that XML files may not contain. */
const escapeXml = (text: string) =>
  text
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const relationships = (entries: Array<[type: string, target: string]>) =>
  `${XML}<Relationships xmlns="${PACKAGE}/relationships">${entries
    .map(
      ([type, target], index) =>
        `<Relationship Id="rId${index + 1}" Type="${OFFICE}/${type}" Target="${target}"/>`,
    )
    .join("")}</Relationships>`;

const contentTypes = (parts: Array<[path: string, type: string]>) =>
  `${XML}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${parts
    .map(
      ([path, type]) =>
        `<Override PartName="${path}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`,
    )
    .join("")}</Types>`;

function zip(files: Record<string, string>): Promise<Uint8Array> {
  const archive = new JSZip();
  for (const [path, text] of Object.entries(files)) archive.file(path, text);
  return archive.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

const DOCX_BREAK = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';

/** Width of the writing area in twentieths of a point. */
const DOCX_WIDTH = 9026;

function tableDocx(rows: string[][]): string {
  const columns = Math.max(...rows.map((row) => row.length));
  const width = Math.floor(DOCX_WIDTH / columns);
  const borders = ["top", "left", "bottom", "right", "insideH", "insideV"]
    .map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`)
    .join("");
  const grid = `<w:gridCol w:w="${width}"/>`.repeat(columns);
  const body = rows
    .map(
      (row) =>
        `<w:tr>${Array.from(
          { length: columns },
          (_, column) =>
            `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:spacing w:after="0"/></w:pPr><w:r><w:t xml:space="preserve">${escapeXml(row[column] ?? "")}</w:t></w:r></w:p></w:tc>`,
        ).join("")}</w:tr>`,
    )
    .join("");
  // Word needs a paragraph after a table.
  return `<w:tbl><w:tblPr><w:tblW w:w="${width * columns}" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${body}</w:tbl><w:p/>`;
}

/** A Word document with headings, paragraphs and tables. */
export function blocksToDocx(blocks: TextBlock[]): Promise<Uint8Array> {
  const body = blocks
    .map(({ text, level, newPage, rows }) => {
      if (rows) return `${newPage ? DOCX_BREAK : ""}${tableDocx(rows)}`;
      const style = level > 0 ? `<w:pStyle w:val="Heading${level}"/>` : "";
      const pageBreak = newPage ? "<w:pageBreakBefore/>" : "";
      return `<w:p><w:pPr>${style}${pageBreak}</w:pPr><w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
    })
    .join("");
  const headings = [32, 26, 24]
    .map(
      (size, index) =>
        `<w:style w:type="paragraph" w:styleId="Heading${index + 1}"><w:name w:val="heading ${index + 1}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${index}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`,
    )
    .join("");
  return zip({
    "[Content_Types].xml": contentTypes([
      ["/word/document.xml", "wordprocessingml.document.main"],
      ["/word/styles.xml", "wordprocessingml.styles"],
    ]),
    "_rels/.rels": relationships([["officeDocument", "word/document.xml"]]),
    "word/_rels/document.xml.rels": relationships([["styles", "styles.xml"]]),
    "word/document.xml": `${XML}<w:document xmlns:w="${WORD}"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    "word/styles.xml": `${XML}<w:styles xmlns:w="${WORD}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="140" w:line="264" w:lineRule="auto"/></w:pPr></w:style>${headings}</w:styles>`,
  });
}

const ODF = {
  office: "urn:oasis:names:tc:opendocument:xmlns:office:1.0",
  style: "urn:oasis:names:tc:opendocument:xmlns:style:1.0",
  table: "urn:oasis:names:tc:opendocument:xmlns:table:1.0",
  text: "urn:oasis:names:tc:opendocument:xmlns:text:1.0",
  fo: "urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0",
  manifest: "urn:oasis:names:tc:opendocument:xmlns:manifest:1.0",
};

function tableOdt(rows: string[][]): string {
  const columns = Math.max(...rows.map((row) => row.length));
  const body = rows
    .map(
      (row) =>
        `<table:table-row>${Array.from(
          { length: columns },
          (_, column) =>
            `<table:table-cell table:style-name="Cell" office:value-type="string"><text:p>${escapeXml(row[column] ?? "")}</text:p></table:table-cell>`,
        ).join("")}</table:table-row>`,
    )
    .join("");
  return `<table:table><table:table-column table:number-columns-repeated="${columns}"/>${body}</table:table><text:p text:style-name="Body"/>`;
}

/** An OpenDocument text (.odt) with headings, paragraphs and tables. */
export function blocksToOdt(blocks: TextBlock[]): Promise<Uint8Array> {
  const body = blocks
    .map(({ text, level, newPage, rows }) => {
      if (rows) {
        return `${newPage ? '<text:p text:style-name="Body_Break"/>' : ""}${tableOdt(rows)}`;
      }
      const content = escapeXml(text);
      if (level > 0) {
        const style = newPage ? `Heading_${level}_Break` : `Heading_${level}`;
        return `<text:h text:style-name="${style}" text:outline-level="${level}">${content}</text:h>`;
      }
      return `<text:p text:style-name="${newPage ? "Body_Break" : "Body"}">${content}</text:p>`;
    })
    .join("");
  const heading = (level: number, size: number) =>
    `<style:style style:name="Heading_${level}" style:display-name="Heading ${level}" style:family="paragraph" style:parent-style-name="Body" style:next-style-name="Body" style:default-outline-level="${level}"><style:paragraph-properties fo:margin-top="0.42cm" fo:margin-bottom="0.14cm" fo:keep-with-next="always"/><style:text-properties fo:font-size="${size}pt" fo:font-weight="bold"/></style:style>`;
  const breaks = ["Body", "Heading_1", "Heading_2", "Heading_3"]
    .map(
      (name) =>
        `<style:style style:name="${name === "Body" ? "Body_Break" : `${name}_Break`}" style:family="paragraph" style:parent-style-name="${name}"><style:paragraph-properties fo:break-before="page"/></style:style>`,
    )
    .join("");
  const archive = new JSZip();
  // The type marker comes first and uncompressed, so the file is recognised.
  archive.file("mimetype", "application/vnd.oasis.opendocument.text", { compression: "STORE" });
  archive.file(
    "META-INF/manifest.xml",
    `${XML}<manifest:manifest xmlns:manifest="${ODF.manifest}" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/></manifest:manifest>`,
  );
  archive.file(
    "styles.xml",
    `${XML}<office:document-styles xmlns:office="${ODF.office}" xmlns:style="${ODF.style}" xmlns:text="${ODF.text}" xmlns:fo="${ODF.fo}" office:version="1.2"><office:styles><style:default-style style:family="paragraph"><style:text-properties style:font-name="Calibri" fo:font-family="Calibri, Carlito, sans-serif" fo:font-size="11pt"/></style:default-style><style:style style:name="Body" style:display-name="Body" style:family="paragraph"><style:paragraph-properties fo:margin-top="0cm" fo:margin-bottom="0.25cm" fo:line-height="110%"/></style:style>${heading(1, 16)}${heading(2, 13)}${heading(3, 12)}</office:styles><office:automatic-styles><style:page-layout style:name="Page"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" fo:margin-top="2.54cm" fo:margin-bottom="2.54cm" fo:margin-left="2.54cm" fo:margin-right="2.54cm"/></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="Page"/></office:master-styles></office:document-styles>`,
  );
  archive.file(
    "content.xml",
    `${XML}<office:document-content xmlns:table="${ODF.table}" xmlns:office="${ODF.office}" xmlns:style="${ODF.style}" xmlns:text="${ODF.text}" xmlns:fo="${ODF.fo}" office:version="1.2"><office:automatic-styles>${breaks}<style:style style:name="Cell" style:family="table-cell"><style:table-cell-properties fo:padding="0.1cm" fo:border="0.5pt solid #000000"/></style:style></office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`,
  );
  return archive.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

const unescapeXml = (text: string) =>
  text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (whole, hex, decimal, name) => {
    if (hex || decimal) {
      const code = hex ? Number.parseInt(hex as string, 16) : Number(decimal);
      return code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[name as string] ?? whole;
  });

/** The headings, paragraphs and table rows of a .docx file, as text. */
export async function docxToBlocks(bytes: Uint8Array): Promise<TextBlock[]> {
  let xml: string | undefined;
  try {
    const archive = await JSZip.loadAsync(bytes);
    xml = await archive.file("word/document.xml")?.async("string");
  } catch {
    // Reported below: a damaged file, or one protected with a password.
  }
  if (!xml) throw new Error("This Word document could not be read.");
  // Text boxes are stored twice, the second time for old versions of Word.
  xml = xml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, "");

  const blocks: TextBlock[] = [];
  let text = "";
  let level = 0;
  let cells: string[] | null = null;
  let newPage = false;
  const finish = () => {
    const trimmed = text.replace(/\s+$/, "");
    if (trimmed) blocks.push({ text: trimmed, level, ...(newPage && { newPage }) });
    if (trimmed) newPage = false;
    text = "";
    level = 0;
  };
  const tokens =
    /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:pStyle w:val="([^"]*)"|<(\/?w:(?:p|tr|tc|numPr|tab|br))(\s[^>]*)?\/?>/g;
  for (const [, run, style, tag, attributes] of xml.matchAll(tokens)) {
    if (run !== undefined) text += unescapeXml(run);
    else if (style !== undefined) {
      const heading = /^heading\s?([1-9])$/i.exec(style);
      if (heading) level = Math.min(3, Number(heading[1]));
      else if (/^title$/i.test(style)) level = 1;
    } else if (tag === "w:numPr") text = `• ${text}`;
    // Tab stops in the paragraph's settings have attributes; a typed tab has none.
    else if (tag === "w:tab" && !attributes?.trim().replace("/", "")) text += "    ";
    else if (tag === "w:br") {
      if (attributes?.includes('"page"')) {
        finish();
        newPage = blocks.length > 0;
      } else text += "\n";
    } else if (tag === "w:tr") {
      finish();
      cells = [];
    } else if (tag === "/w:tc" && cells) {
      cells.push(text.trim());
      text = "";
    } else if (tag === "/w:tr" && cells) {
      text = cells.join("  |  ");
      cells = null;
      level = 0;
      finish();
    } else if (tag === "/w:p") {
      if (cells) text += " ";
      else finish();
    }
  }
  finish();
  return blocks;
}

/** The paragraphs of a text file. */
export function textToBlocks(bytes: Uint8Array): TextBlock[] {
  let text: string;
  if (bytes[0] === 0xff && bytes[1] === 0xfe) text = new TextDecoder("utf-16le").decode(bytes);
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) text = new TextDecoder("utf-16be").decode(bytes);
  else {
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      text = new TextDecoder("windows-1252").decode(bytes);
    }
  }
  return text.split(/\r\n|\r|\n/).map((line) => ({ text: line, level: 0 }));
}

/** Split a paragraph into lines that fit the width. Words longer than a line are broken. */
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const fits = (line: string) => font.widthOfTextAtSize(line, size) <= width;
  return text.split("\n").flatMap((paragraph) => {
    const lines: string[] = [];
    let line = "";
    for (const word of paragraph.split(/(?<=\s)(?=\S)/)) {
      if (fits((line + word).trimEnd())) {
        line += word;
        continue;
      }
      if (line) lines.push(line.trimEnd());
      line = "";
      for (const character of word) {
        if (line && !fits(line + character)) {
          lines.push(line);
          line = "";
        }
        line += character;
      }
    }
    lines.push(line.trimEnd());
    return lines;
  });
}

const MARGIN = 64;
const SIZES = [11, 18, 15, 12.5];

/** A PDF of plain headings and paragraphs on A4 pages. */
export async function blocksToPdf(blocks: TextBlock[], title: string): Promise<Uint8Array> {
  if (!blocks.some(({ text }) => text.trim())) throw new Error("This file has no text to convert.");
  const output = await PDFDocument.create();
  output.setTitle(title);
  output.setProducer("PDF Studio");
  output.setCreator("PDF Studio");
  const regular = await output.embedFont(StandardFonts.Helvetica);
  const bold = await output.embedFont(StandardFonts.HelveticaBold);
  // Every PDF viewer has these fonts, but they only cover Western European letters.
  const known = new Set(regular.getCharacterSet());
  const clean = (text: string) => {
    const simple = text
      .normalize("NFC")
      .replace(/\t/g, "    ")
      .replace(/[\u00a0\u2000-\u200a\u202f]/g, " ")
      .replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, "")
      .replace(/[\u2010\u2011\u2212]/g, "-")
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "");
    for (const character of simple) {
      if (character !== "\n" && !known.has(character.codePointAt(0) ?? 0)) {
        throw new Error(
          `The basic conversion cannot write “${character}”. Install LibreOffice to convert this file.`,
        );
      }
    }
    return simple;
  };

  const { width, height } = PAGE_SIZES.a4;
  let page = output.addPage([width, height]);
  let y = height - MARGIN;
  const addPage = () => {
    page = output.addPage([width, height]);
    y = height - MARGIN;
  };
  for (const { text, level, newPage } of blocks) {
    if (newPage && y < height - MARGIN) addPage();
    const font = level > 0 ? bold : regular;
    const size = SIZES[level];
    if (level > 0 && y < height - MARGIN) y -= size * 0.6;
    for (const line of wrap(clean(text), font, size, width - MARGIN * 2)) {
      if (y - size < MARGIN) addPage();
      y -= size;
      if (line) page.drawText(line, { x: MARGIN, y, size, font });
      y -= size * 0.4;
    }
    y -= size * 0.3;
  }
  return output.save();
}
