import type { FileFilter } from "../platform";

/** Files that can be turned into a PDF with LibreOffice. */
export const OFFICE_EXTENSIONS = [
  "doc",
  "docx",
  "docm",
  "dot",
  "dotx",
  "odt",
  "ott",
  "rtf",
  "txt",
  "html",
  "htm",
  "xml",
  "wpd",
  "pages",
  "ppt",
  "pptx",
  "pptm",
  "pps",
  "ppsx",
  "pot",
  "potx",
  "odp",
  "otp",
  "key",
  "xls",
  "xlsx",
  "xlsm",
  "xlsb",
  "ods",
  "ots",
  "csv",
  "numbers",
  "odg",
  "vsd",
  "vsdx",
  "pub",
];

/** Images that become PDF pages in the app itself. */
export const IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "gif", "bmp"];

export const TO_PDF_FILTERS: FileFilter[] = [
  { name: "Documents and images", extensions: [...OFFICE_EXTENSIONS, ...IMAGE_EXTENSIONS] },
  {
    name: "Word and text documents",
    extensions: ["doc", "docx", "odt", "rtf", "txt", "html", "htm", "pages"],
  },
  { name: "Presentations", extensions: ["ppt", "pptx", "pps", "ppsx", "odp", "key"] },
  { name: "Spreadsheets", extensions: ["xls", "xlsx", "xlsm", "ods", "csv", "numbers"] },
  { name: "Images", extensions: IMAGE_EXTENSIONS },
];

export function extensionOf(name: string): string {
  const match = /\.([^.\\/]+)$/.exec(name);
  return match ? match[1].toLowerCase() : "";
}

export function baseName(name: string): string {
  return name.replace(/\.[^.\\/]+$/, "") || "document";
}

export type InputKind = "image" | "office" | "pdf" | "unsupported";

export function inputKind(name: string): InputKind {
  const extension = extensionOf(name);
  if (extension === "pdf") return "pdf";
  if (IMAGE_EXTENSIONS.includes(extension)) return "image";
  if (OFFICE_EXTENSIONS.includes(extension)) return "office";
  return "unsupported";
}

type OfficeFormat = "docx" | "pptx" | "xlsx" | "odt";
type AppFormat = "png" | "jpg" | "txt" | "md" | "html";
export type FromPdfFormat = OfficeFormat | AppFormat;

export interface FromPdfOption {
  id: FromPdfFormat;
  label: string;
  description: string;
  extension: string;
  /** Needs LibreOffice (desktop app). */
  office: boolean;
  /** Produces one file per page. */
  perPage?: boolean;
}

export const FROM_PDF_OPTIONS: FromPdfOption[] = [
  {
    id: "docx",
    label: "Word",
    description: "Editable .docx with the fonts, headings, lists, tables and pictures.",
    extension: "docx",
    office: true,
  },
  {
    id: "pptx",
    label: "PowerPoint",
    description: "One slide per page (.pptx).",
    extension: "pptx",
    office: true,
  },
  {
    id: "xlsx",
    label: "Excel",
    description: "Text split into rows and columns (.xlsx). Best for simple tables.",
    extension: "xlsx",
    office: true,
  },
  {
    id: "odt",
    label: "OpenDocument",
    description: "Editable .odt for LibreOffice Writer.",
    extension: "odt",
    office: true,
  },
  {
    id: "png",
    label: "PNG images",
    description: "One sharp image per page.",
    extension: "png",
    office: false,
    perPage: true,
  },
  {
    id: "jpg",
    label: "JPG images",
    description: "One smaller image per page.",
    extension: "jpg",
    office: false,
    perPage: true,
  },
  {
    id: "txt",
    label: "Plain text",
    description: "Just the text (.txt).",
    extension: "txt",
    office: false,
  },
  {
    id: "md",
    label: "Markdown",
    description: "Text with headings and lists (.md).",
    extension: "md",
    office: false,
  },
  {
    id: "html",
    label: "Web page",
    description: "Readable HTML page (.html).",
    extension: "html",
    office: false,
  },
];

/** File name for page `index` (0-based) of `total` when a PDF becomes one file per page. */
export function pageFileName(base: string, index: number, total: number, extension: string) {
  const digits = String(total).length;
  return `${base}-page-${String(index + 1).padStart(digits, "0")}.${extension}`;
}
