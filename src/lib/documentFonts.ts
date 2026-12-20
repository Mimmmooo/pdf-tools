import { withUnicodeMap } from "./pdf/fontCmap";

/**
 * The fonts inside the open PDFs, ready for typing. Edited text is written in the very font the
 * PDF uses; letters that font does not hold come from its closest full look-alike.
 */

/** What pdf.js tells about a font when asked for its extra properties. */
export interface PdfFontObject {
  name?: string;
  bold?: boolean;
  black?: boolean;
  italic?: boolean;
  data?: Uint8Array | null;
  missingFile?: boolean;
  isType3Font?: boolean;
  vertical?: boolean;
  toFontChar?: ArrayLike<number | undefined>;
  widths?: ArrayLike<number | undefined>;
  toUnicode?: { _map?: ArrayLike<string | number | undefined> };
}

interface DocumentFont {
  label: string;
  bytes: Uint8Array;
}

const PREFIX = "PDF font ";
/** Kept work names its fonts, so the fonts of another time must not have the same names. */
const SESSION = Date.now().toString(36);
const fonts = new Map<string, DocumentFont>();
let count = 0;
const known = new WeakMap<PdfFontObject, Promise<string | null>>();

export const isDocumentFont = (face: string | null | undefined): boolean =>
  Boolean(face?.startsWith(PREFIX));

/** The font file behind a name made by {@link loadDocumentFont}. */
export const documentFontBytes = (face: string): Uint8Array | undefined => fonts.get(face)?.bytes;

/** A font with the name it is known by, to keep it with the text that uses it. */
export function documentFont(face: string): (DocumentFont & { face: string }) | undefined {
  const font = fonts.get(face);
  return font && { face, ...font };
}

async function addFont(face: string, font: DocumentFont): Promise<void> {
  // No weight or style: the file is already the bold or italic one.
  const loaded = await new FontFace(face, font.bytes as BufferSource, { weight: "1 1000" }).load();
  document.fonts.add(loaded);
  fonts.set(face, font);
}

/** Make a font available again under the name it had. */
export async function restoreDocumentFont({
  face,
  label,
  bytes,
}: DocumentFont & { face: string }): Promise<void> {
  if (!fonts.has(face)) await addFont(face, { label, bytes });
}

/** A font's name for the font menu. */
export const fontLabel = (face: string): string => fonts.get(face)?.label ?? face;

/** "ABCDEF+TimesNewRomanPS-BoldMT" as "Times New Roman Bold". */
export function readableFontName(name: string | undefined): string {
  return (name ?? "")
    .replace(/^[A-Z]{6}\+/, "")
    .replace(/(PS)?MT\b|PS(?=-|$)/g, "")
    .replace(/[-,_]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\b(Regular|Regu|Roman)$/, "")
    .trim();
}

async function load(font: PdfFontObject): Promise<string | null> {
  if (!font.data || font.missingFile || font.isType3Font || font.vertical) return null;
  if (!font.toFontChar || !font.toUnicode?._map) return null;
  try {
    const bytes = withUnicodeMap(font.data, font.toUnicode._map, font.toFontChar, font.widths);
    if (!bytes) return null;
    count += 1;
    const face = `${PREFIX}${SESSION}-${count}`;
    await addFont(face, {
      label: `${readableFontName(font.name) || "PDF font"} (original)`,
      bytes,
    });
    return face;
  } catch {
    return null;
  }
}

/** Make a font of the PDF usable for typing. Gives its name, or null when that is not possible. */
export function loadDocumentFont(font: PdfFontObject | undefined): Promise<string | null> {
  if (!font) return Promise.resolve(null);
  let loading = known.get(font);
  if (!loading) {
    loading = load(font);
    known.set(font, loading);
  }
  return loading;
}
