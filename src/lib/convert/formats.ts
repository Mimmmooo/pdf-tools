import { PICTURE_EXTENSIONS } from "../pictures/kinds";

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
export const IMAGE_EXTENSIONS = PICTURE_EXTENSIONS;

/** The same for a file input: browsers do not take all of them for pictures. */
export const PICTURE_FILES = ["image/*", ...IMAGE_EXTENSIONS.map((own) => `.${own}`)].join(",");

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

type OfficeFormat = "docx" | "pptx" | "odt";
/** Picture formats a page can be saved in. */
export const PAGE_IMAGE_FORMATS = ["png", "jpg", "webp", "tiff", "bmp", "gif"] as const;
export type PageImageFormat = (typeof PAGE_IMAGE_FORMATS)[number];

export const isPageImageFormat = (format: string): format is PageImageFormat =>
  (PAGE_IMAGE_FORMATS as readonly string[]).includes(format);

/** "pdf" is the same PDF made smaller. */
type AppFormat = PageImageFormat | "txt" | "md" | "html" | "pdf";
export type FromPdfFormat = OfficeFormat | AppFormat;

/** File name for page `index` (0-based) of `total` when a PDF becomes one file per page. */
export function pageFileName(base: string, index: number, total: number, extension: string) {
  const digits = String(total).length;
  return `${base}-page-${String(index + 1).padStart(digits, "0")}.${extension}`;
}
