import type { PDFDocumentProxy } from "./pdfjs";

const PAPERS: Array<[name: string, width: number, height: number]> = [
  ["A3", 297, 420],
  ["A4", 210, 297],
  ["A5", 148, 210],
  ["Letter", 215.9, 279.4],
  ["Legal", 215.9, 355.6],
];

/** "A4, 210 × 297 mm" for a size in points. */
export function describePaper(width: number, height: number): string {
  const [x, y] = [width, height].map((points) => (points / 72) * 25.4);
  const near = (a: number, b: number) => Math.abs(a - b) < 1.5;
  const paper = PAPERS.find(
    ([, short, long]) => near(Math.min(x, y), short) && near(Math.max(x, y), long),
  );
  const size = `${Math.round(x)} × ${Math.round(y)} mm`;
  if (!paper) return size;
  return `${paper[0]}${x > y ? " landscape" : ""}, ${size}`;
}

export function describeSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} bytes`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} kB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

/** The moment a PDF date such as "D:20261219230400+06'00'" stands for. */
export function parsePdfDate(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const match =
    /^(?:D:)?(\d{4})(\d\d)?(\d\d)?(\d\d)?(\d\d)?(\d\d)?(?:(Z)|([+-])(\d\d)'?(\d\d)?)?/.exec(value);
  if (!match) return null;
  const [, year, month = "01", day = "01", hour = "00", minute = "00", second = "00"] = match;
  const [, , , , , , , , sign, offsetHours, offsetMinutes = "00"] = match;
  const offset = sign ? `${sign}${offsetHours}:${offsetMinutes}` : match[7] ? "Z" : "";
  const date = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}${offset}`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** What a PDF says about itself, for the Details window. Empty fields are left out. */
export async function documentDetails(
  pdf: PDFDocumentProxy,
  file: { name: string; path: string | null; bytes: Uint8Array },
): Promise<Array<[label: string, value: string]>> {
  const [{ info }, page] = await Promise.all([pdf.getMetadata(), pdf.getPage(1)]);
  const field = info as Record<string, unknown>;
  const text = (name: string) => (typeof field[name] === "string" ? field[name].trim() : "");
  const date = (name: string) =>
    parsePdfDate(field[name])?.toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }) ?? "";
  const { width, height } = page.getViewport({ scale: 1 });
  const rows: Array<[string, string]> = [
    ["File", file.name],
    ["Location", file.path ?? ""],
    ["Size", describeSize(file.bytes.byteLength)],
    ["Pages", String(pdf.numPages)],
    ["Page size", describePaper(width, height)],
    ["Title", text("Title")],
    ["Author", text("Author")],
    ["Subject", text("Subject")],
    ["Keywords", text("Keywords")],
    ["Created", date("CreationDate")],
    ["Changed", date("ModDate")],
    ["Made with", text("Creator") || text("Producer")],
    ["PDF version", text("PDFFormatVersion")],
  ];
  return rows.filter(([, value]) => value !== "");
}
