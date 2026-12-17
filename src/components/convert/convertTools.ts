import type { FromPdfFormat } from "../../lib/convert/formats";
import { IMAGE_EXTENSIONS } from "../../lib/convert/formats";

/** A file kind shown as a coloured badge, using the colours people know from each app. */
export interface Badge {
  label: string;
  tone: "pdf" | "word" | "powerpoint" | "excel" | "image" | "text" | "office";
}

export const BADGES = {
  pdf: { label: "PDF", tone: "pdf" },
  word: { label: "Word", tone: "word" },
  powerpoint: { label: "PowerPoint", tone: "powerpoint" },
  excel: { label: "Excel", tone: "excel" },
  images: { label: "Images", tone: "image" },
  text: { label: "Text", tone: "text" },
  documents: { label: "Other files", tone: "office" },
} satisfies Record<string, Badge>;

export type ToolId =
  | "word-to-pdf"
  | "powerpoint-to-pdf"
  | "excel-to-pdf"
  | "images-to-pdf"
  | "documents-to-pdf"
  | "pdf-to-word"
  | "pdf-to-powerpoint"
  | "pdf-to-excel"
  | "pdf-to-images"
  | "pdf-to-text";

interface ToolBase {
  id: ToolId;
  title: string;
  description: string;
  from: Badge;
  to: Badge;
  /** What the app can do without LibreOffice, for tools that otherwise need it. */
  basic?: {
    description: string;
    /** The only file types ("to" tools) the basic conversion reads. */
    extensions?: string[];
  };
}

export interface ToPdfTool extends ToolBase {
  direction: "to";
  /** File types this tool accepts. */
  extensions: string[];
  /** Needs LibreOffice. */
  office: boolean;
}

export interface FromPdfTool extends ToolBase {
  direction: "from";
  /** Output formats to choose from; the first is the default. */
  formats: Array<{ id: FromPdfFormat; label: string }>;
}

export type ConvertTool = ToPdfTool | FromPdfTool;

export const TO_PDF_TOOLS: ToPdfTool[] = [
  {
    id: "word-to-pdf",
    direction: "to",
    title: "Word to PDF",
    description: "Documents keep their fonts, pictures and page layout.",
    from: BADGES.word,
    to: BADGES.pdf,
    extensions: ["doc", "docx", "docm", "dot", "dotx", "rtf", "odt", "ott", "pages"],
    office: true,
    basic: {
      description: "Only the text of .docx files, without pictures, fonts or layout.",
      extensions: ["docx"],
    },
  },
  {
    id: "powerpoint-to-pdf",
    direction: "to",
    title: "PowerPoint to PDF",
    description: "One page for every slide.",
    from: BADGES.powerpoint,
    to: BADGES.pdf,
    extensions: ["ppt", "pptx", "pptm", "pps", "ppsx", "pot", "potx", "odp", "otp", "key"],
    office: true,
  },
  {
    id: "excel-to-pdf",
    direction: "to",
    title: "Excel to PDF",
    description: "Spreadsheets and CSV files, sheet by sheet.",
    from: BADGES.excel,
    to: BADGES.pdf,
    extensions: ["xls", "xlsx", "xlsm", "xlsb", "ods", "ots", "csv", "numbers"],
    office: true,
  },
  {
    id: "images-to-pdf",
    direction: "to",
    title: "Images to PDF",
    description: "Photos and scans in one PDF, in the order you choose.",
    from: BADGES.images,
    to: BADGES.pdf,
    extensions: IMAGE_EXTENSIONS,
    office: false,
  },
  {
    id: "documents-to-pdf",
    direction: "to",
    title: "Other files to PDF",
    description: "Text, web pages, drawings and other office files.",
    from: BADGES.documents,
    to: BADGES.pdf,
    extensions: ["txt", "html", "htm", "xml", "wpd", "odg", "vsd", "vsdx", "pub"],
    office: true,
    basic: { description: "Plain text files (.txt) only.", extensions: ["txt"] },
  },
];

export const FROM_PDF_TOOLS: FromPdfTool[] = [
  {
    id: "pdf-to-word",
    direction: "from",
    title: "PDF to Word",
    description: "An editable document with the fonts, headings, tables and pictures.",
    from: BADGES.pdf,
    to: BADGES.word,
    formats: [
      { id: "docx", label: "Word (.docx)" },
      { id: "odt", label: "OpenDocument (.odt)" },
    ],
    basic: { description: "Headings and paragraphs as a .docx file, without pictures or design." },
  },
  {
    id: "pdf-to-powerpoint",
    direction: "from",
    title: "PDF to PowerPoint",
    description: "One slide for every page.",
    from: BADGES.pdf,
    to: BADGES.powerpoint,
    formats: [{ id: "pptx", label: "PowerPoint (.pptx)" }],
  },
  {
    id: "pdf-to-excel",
    direction: "from",
    title: "PDF to Excel",
    description: "Tables split into rows and columns. Works best on simple tables.",
    from: BADGES.pdf,
    to: BADGES.excel,
    formats: [{ id: "xlsx", label: "Excel (.xlsx)" }],
    basic: { description: "The same rows and columns, in a plain .xlsx file." },
  },
  {
    id: "pdf-to-images",
    direction: "from",
    title: "PDF to images",
    description: "Every page as a picture.",
    from: BADGES.pdf,
    to: BADGES.images,
    formats: [
      { id: "png", label: "PNG (sharpest)" },
      { id: "jpg", label: "JPG (smaller files)" },
    ],
  },
  {
    id: "pdf-to-text",
    direction: "from",
    title: "PDF to text",
    description: "Just the words, as plain text, Markdown or a web page.",
    from: BADGES.pdf,
    to: BADGES.text,
    formats: [
      { id: "txt", label: "Plain text (.txt)" },
      { id: "md", label: "Markdown (.md)" },
      { id: "html", label: "Web page (.html)" },
    ],
  },
];

export const ALL_TOOLS: ConvertTool[] = [...TO_PDF_TOOLS, ...FROM_PDF_TOOLS];

/** Formats that need LibreOffice, or the basic conversion. */
export const OFFICE_FORMATS: ReadonlySet<FromPdfFormat> = new Set<FromPdfFormat>([
  "docx",
  "odt",
  "pptx",
  "xlsx",
]);

export const needsOffice = (tool: ConvertTool): boolean =>
  tool.direction === "to"
    ? tool.office
    : tool.formats.every((format) => OFFICE_FORMATS.has(format.id));
