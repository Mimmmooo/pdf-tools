import type { LucideIcon } from "lucide-react";
import {
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  Files,
  FileType2,
  Hash,
  Image,
  Images,
  Presentation,
} from "lucide-react";
import type { FromPdfFormat } from "../../lib/convert/formats";
import { IMAGE_EXTENSIONS } from "../../lib/convert/formats";

/** The kinds of files that become a PDF. */
export type SourceId = "word" | "powerpoint" | "excel" | "images" | "documents";

/** A kind of file that becomes a PDF. */
export interface ToPdfTool {
  id: SourceId;
  /** Shown on its tile. */
  label: string;
  icon: LucideIcon;
  /** For example "Word to PDF". */
  title: string;
  description: string;
  /** File types this tool accepts. */
  extensions: string[];
  /** Needs LibreOffice. */
  office: boolean;
  /** What the app can do without LibreOffice, if anything. */
  basic?: {
    description: string;
    /** The only file types the basic conversion reads. */
    extensions: string[];
  };
}

/** A format a PDF can become. */
export interface FromPdfTarget {
  id: FromPdfFormat;
  /** Shown on its tile. */
  label: string;
  /** File type, under the label. */
  extension: string;
  icon: LucideIcon;
  /** For example "PDF to Word". */
  title: string;
  description: string;
  /** What the app can do without LibreOffice, for formats that otherwise need it. */
  basic?: { description: string };
}

export const TO_PDF_TOOLS: ToPdfTool[] = [
  {
    id: "word",
    icon: FileText,
    label: "Word",
    title: "Word to PDF",
    description: "Documents keep their fonts, pictures and page layout.",
    extensions: ["doc", "docx", "docm", "dot", "dotx", "rtf", "odt", "ott", "pages"],
    office: true,
    basic: {
      description: "Only the text of .docx files, without pictures, fonts or layout.",
      extensions: ["docx"],
    },
  },
  {
    id: "powerpoint",
    icon: Presentation,
    label: "PowerPoint",
    title: "PowerPoint to PDF",
    description: "One page for every slide.",
    extensions: ["ppt", "pptx", "pptm", "pps", "ppsx", "pot", "potx", "odp", "otp", "key"],
    office: true,
  },
  {
    id: "excel",
    icon: FileSpreadsheet,
    label: "Excel",
    title: "Excel to PDF",
    description: "Spreadsheets and CSV files, sheet by sheet.",
    extensions: ["xls", "xlsx", "xlsm", "xlsb", "ods", "ots", "csv", "numbers"],
    office: true,
  },
  {
    id: "images",
    icon: Images,
    label: "Images",
    title: "Images to PDF",
    description: "Photos and scans in one PDF, in the order you choose.",
    extensions: IMAGE_EXTENSIONS,
    office: false,
  },
  {
    id: "documents",
    icon: Files,
    label: "Other files",
    title: "Other files to PDF",
    description: "Text, web pages, drawings and other office files.",
    extensions: ["txt", "html", "htm", "xml", "wpd", "odg", "vsd", "vsdx", "pub"],
    office: true,
    basic: { description: "Plain text files (.txt) only.", extensions: ["txt"] },
  },
];

export const FROM_PDF_TARGETS: FromPdfTarget[] = [
  {
    id: "docx",
    label: "Word",
    extension: ".docx",
    icon: FileText,
    title: "PDF to Word",
    description: "An editable document with the fonts, headings, tables and pictures.",
    basic: {
      description: "Headings, paragraphs and tables as a .docx file, without pictures or design.",
    },
  },
  {
    id: "odt",
    label: "OpenDocument",
    extension: ".odt",
    icon: FileType2,
    title: "PDF to OpenDocument",
    description: "An editable document for LibreOffice Writer.",
    basic: {
      description: "Headings, paragraphs and tables as an .odt file, without pictures or design.",
    },
  },
  {
    id: "pptx",
    label: "PowerPoint",
    extension: ".pptx",
    icon: Presentation,
    title: "PDF to PowerPoint",
    description: "One slide for every page.",
  },
  {
    id: "png",
    label: "PNG images",
    extension: ".png",
    icon: FileImage,
    title: "PDF to PNG",
    description: "Every page as a sharp picture.",
  },
  {
    id: "jpg",
    label: "JPG images",
    extension: ".jpg",
    icon: Image,
    title: "PDF to JPG",
    description: "Every page as a smaller picture.",
  },
  {
    id: "txt",
    label: "Plain text",
    extension: ".txt",
    icon: FileText,
    title: "PDF to text",
    description: "Just the words.",
  },
  {
    id: "md",
    label: "Markdown",
    extension: ".md",
    icon: Hash,
    title: "PDF to Markdown",
    description: "The words, with headings and lists.",
  },
  {
    id: "html",
    label: "Web page",
    extension: ".html",
    icon: FileCode2,
    title: "PDF to web page",
    description: "The words as a page that opens in any browser.",
  },
];

/** Formats that need LibreOffice, or the basic conversion. */
export const OFFICE_FORMATS: ReadonlySet<FromPdfFormat> = new Set<FromPdfFormat>([
  "docx",
  "odt",
  "pptx",
]);
