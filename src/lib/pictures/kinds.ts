/** Picture files the app can open: every extension belongs to one of the kinds below. */
export const PICTURE_EXTENSIONS = [
  ...["jpg", "jpeg", "jpe", "jfif", "png", "apng", "webp", "gif", "bmp", "dib"],
  ...["tif", "tiff", "heic", "heif", "hif", "avif", "jxl"],
  ...["jp2", "j2k", "jpf", "jpx", "j2c", "jpc"],
  ...["svg", "svgz", "ico", "cur", "psd", "psb", "tga"],
  ...["pbm", "pgm", "ppm", "pnm", "pam", "qoi", "pcx"],
  // Photos as the sensor of a camera saw them.
  ...["dng", "cr2", "cr3", "nef", "nrw", "arw", "sr2", "orf", "rw2", "raf", "pef", "srw"],
];

export type PictureKind =
  /** What the web view opens by itself. */
  | "common"
  | "tiff"
  /** HEIC and AVIF: newer web views open some of them. */
  | "heif"
  | "jxl"
  | "jp2"
  | "svg"
  | "gzip"
  | "raw"
  | "simple"
  | "unknown";

const textAt = (bytes: Uint8Array, from: number, length: number) =>
  String.fromCharCode(...bytes.subarray(from, from + length));

const startsWith = (bytes: Uint8Array, ...signs: number[]) =>
  signs.every((sign, index) => bytes[index] === sign);

/** What a file is, by its first bytes: its name may be wrong or missing. */
export function pictureKind(bytes: Uint8Array): PictureKind {
  const start = textAt(bytes, 0, 16);
  if (startsWith(bytes, 0xff, 0xd8, 0xff) || start.startsWith("\x89PNG")) return "common";
  if (/^GIF8|^BM|^RIFF[^]{4}WEBP/.test(start)) return "common";
  if (startsWith(bytes, 0, 0, 1, 0) || startsWith(bytes, 0, 0, 2, 0)) {
    // An icon tells how many pictures it has; the first four bytes alone may be a TGA picture.
    if (bytes[4] > 0 && bytes[5] === 0 && bytes[9] === 0) return "common";
  }
  if (/^FUJIFILMCCD-RAW|^II(RO|RS|U\0)|^MMOR/.test(start)) return "raw";
  if (/^II[*+]\0|^MM\0[*+]/.test(start)) return "tiff";
  if (start.slice(4, 8) === "ftyp") {
    const brands = textAt(bytes, 8, Math.min(120, (bytes[2] << 8) | bytes[3]) - 8);
    if (brands.startsWith("crx")) return "raw";
    if (/jp2|jpx|jpm/.test(brands.slice(0, 4))) return "jp2";
    if (/hei[cxms]|hev[cxms]|mif[12]|msf1|avi[fs]|avc[is]|jpeg|j2ki/.test(brands)) return "heif";
  }
  if (start.slice(4, 8) === "jP  " || startsWith(bytes, 0xff, 0x4f, 0xff, 0x51)) return "jp2";
  if (start.slice(4, 8) === "JXL " || startsWith(bytes, 0xff, 0x0a)) return "jxl";
  if (startsWith(bytes, 0x1f, 0x8b)) return "gzip";
  if (/^8BPS|^qoif|^P[1-7]\s/.test(start) || (bytes[0] === 10 && bytes[1] <= 5 && bytes[2] <= 1)) {
    return "simple";
  }
  const head = new TextDecoder(startsWith(bytes, 0xff, 0xfe) ? "utf-16le" : "utf-8").decode(
    bytes.subarray(0, 4096),
  );
  if (/^\s*</.test(head.replace(/^\ufeff/, "")) && /<svg[\s>:]/i.test(head)) return "svg";
  return "unknown";
}
