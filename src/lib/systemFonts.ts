import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { fontFileKey, textFormat } from "./annotations";
import type { Annotation, FontFamily, FontFiles, TextFormatting } from "./annotations";
import { documentFontBytes, isDocumentFont } from "./documentFonts";
import { LOOK_ALIKES } from "./fontNames";
import { isDesktop } from "./platform";
import { fallbackFamilies } from "./scripts";

/** One face of a font installed on this computer (from the Rust `list_fonts` command). */
export interface SystemFontFace {
  family: string;
  style: string;
  postscript: string;
  path: string;
  index: number;
  weight: number;
  italic: boolean;
  cff: boolean;
  /** Comes with the app: the page loads it before showing text in it. */
  bundled?: boolean;
  /** Has Bangla letters. */
  bengali?: boolean;
}

let faces: SystemFontFace[] | null = null;
let loading: Promise<SystemFontFace[]> | null = null;

/** Installed font faces (empty in the browser build). Read once per run. */
export function loadSystemFonts(): Promise<SystemFontFace[]> {
  if (faces) return Promise.resolve(faces);
  if (!loading) {
    loading = (isDesktop() ? invoke<SystemFontFace[]>("list_fonts") : Promise.resolve([]))
      .catch(() => [])
      .then((list) => {
        faces = list;
        return list;
      });
  }
  return loading;
}

/** The installed faces if they have been read already. */
export function cachedSystemFonts(): SystemFontFace[] {
  return faces ?? [];
}

/** Sorted, unique family names. */
export function fontFamilies(list: SystemFontFace[]): string[] {
  const names = new Map<string, string>();
  for (const face of list) {
    const key = face.family.toLowerCase();
    if (!names.has(key)) names.set(key, face.family);
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

/** Font families for the font menu, in groups. */
export interface FontMenu {
  /** Families with Bangla letters. */
  bangla: string[];
  /** The others. */
  other: string[];
}

export function fontMenu(list: SystemFontFace[]): FontMenu {
  const bangla = new Set(list.filter((face) => face.bengali).map((face) => face.family));
  const families = fontFamilies(list);
  return {
    bangla: families.filter((family) => bangla.has(family)),
    other: families.filter((family) => !bangla.has(family)),
  };
}

const listeners = new Set<(list: SystemFontFace[]) => void>();

/** Installed font families and those that come with the app, for the font menu. */
export function useSystemFontFamilies(): FontMenu {
  const [menu, setMenu] = useState<FontMenu>(() => fontMenu(cachedSystemFonts()));
  useEffect(() => {
    let cancelled = false;
    const show = (list: SystemFontFace[]) => {
      if (!cancelled) setMenu(fontMenu(list));
    };
    listeners.add(show);
    void loadSystemFonts().then(show);
    return () => {
      cancelled = true;
      listeners.delete(show);
    };
  }, []);
  return menu;
}

/** Download a family of Google Fonts; afterwards it is in the font menu like the others. */
export async function addGoogleFont(family: string): Promise<void> {
  await invoke("add_font", { family });
  faces = null;
  loading = null;
  const list = await loadSystemFonts();
  listeners.forEach((show) => show(list));
}

const webFonts = new Map<string, Promise<void>>();

/**
 * Make a font that comes with the app usable on the page (the page only knows installed fonts).
 * Does nothing for installed fonts, in the browser build, or when the font is loaded already.
 */
export async function ensureWebFont(family: string, bold = false, italic = false): Promise<void> {
  if (!isDesktop() || typeof FontFace === "undefined" || typeof document === "undefined") return;
  const face = pickFace(await loadSystemFonts(), family, bold, italic);
  if (!face?.bundled) return;
  const key = `${face.path}#${face.index}`;
  let loading = webFonts.get(key);
  if (!loading) {
    loading = invoke<ArrayBuffer>("read_font", { path: face.path, index: face.index })
      .then((buffer) =>
        new FontFace(face.family, buffer, {
          weight: String(face.weight),
          style: face.italic ? "italic" : "normal",
        }).load(),
      )
      .then((loaded) => {
        document.fonts.add(loaded);
      })
      .catch(() => undefined);
    webFonts.set(key, loading);
  }
  return loading;
}

/** Load the fonts text in this format needs on the page, including its Bangla and Unicode fonts. */
export function ensureWebFontsFor(
  text: string,
  format: Pick<TextFormatting, "fontFace" | "fallbackFace" | "bold" | "italic"> & {
    font: FontFamily;
  },
): Promise<unknown> {
  const families = [
    ...[format.fontFace, format.fallbackFace].filter((face): face is string => Boolean(face)),
    ...fallbackFamilies(text, format.font),
  ];
  return Promise.all(
    families.map((family) => ensureWebFont(family, format.bold ?? false, format.italic ?? false)),
  );
}

/** The face of a family closest to the wanted style (an exact match when there is one). */
export function pickFace(
  list: SystemFontFace[],
  family: string,
  bold: boolean,
  italic: boolean,
): SystemFontFace | undefined {
  const wanted = family.toLowerCase();
  const candidates = list.filter((face) => face.family.toLowerCase() === wanted);
  const weight = bold ? 700 : 400;
  const score = (face: SystemFontFace) =>
    (face.italic === italic ? 0 : 1000) +
    Math.abs(face.weight - weight) +
    // Prefer plain faces over condensed, rounded and other variants of the same weight.
    (/condensed|compressed|narrow|rounded|outline|shadow/i.test(face.style) ? 50 : 0);
  return candidates.sort((a, b) => score(a) - score(b))[0];
}

const squash = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Open fonts LibreOffice and others use in place of common fonts, by squashed name. */
const ALIASES: Record<string, string> = {
  carlito: "calibri",
  caladea: "cambria",
  liberationsans: "arial",
  liberationserif: "timesnewroman",
  liberationmono: "couriernew",
  arimo: "arial",
  tinos: "timesnewroman",
  cousine: "couriernew",
  timesroman: "times",
  timesnewromanps: "timesnewroman",
  arialmt: "arial",
  helvetica: "arial",
  helveticaneue: "arial",
  times: "timesnewroman",
  courier: "couriernew",
  // The fonts of LaTeX documents.
  nimbusromno9l: "timesnewroman",
  nimbussanl: "arial",
  nimbusmonl: "couriernew",
  texgyretermes: "timesnewroman",
  texgyreheros: "arial",
  texgyrecursor: "couriernew",
};

/** Fonts that come with the app and have the same letter widths as common ones. */
const SAME_WIDTHS: Record<string, string> = {
  arial: "arimo",
  timesnewroman: "tinos",
  couriernew: "cousine",
  calibri: "carlito",
  cambria: "caladea",
  georgia: "gelasio",
  comicsansms: "comicneue",
};

/** Fonts that come with the app and look like others, by squashed names. */
const SIMILAR: Record<string, string> = Object.fromEntries(
  Object.entries(LOOK_ALIKES).map(([name, open]) => [squash(name), squash(open)]),
);

/**
 * The installed family that a PDF font name (such as "ABCDEF+Georgia-BoldItalic" or
 * "TimesNewRomanPSMT") refers to, or null when it is not installed.
 */
export function matchInstalledFamily(
  list: SystemFontFace[],
  pdfFontName: string | undefined,
): string | null {
  if (!pdfFontName || list.length === 0) return null;
  const clean = pdfFontName.replace(/^[A-Z]{6}\+/, "").replace(/^\//, "");
  const byPostscript = list.find((face) => face.postscript && face.postscript === clean);
  if (byPostscript) return byPostscript.family;
  let base = squash(clean.split(/[-,]/)[0]);
  base = ALIASES[base] ?? base;
  const stripped = base.replace(/(ps)?mt$/, "").replace(/ps$/, "");
  const families = fontFamilies(list);
  const names = [base, ALIASES[stripped] ?? stripped];
  const standIns = [SAME_WIDTHS, SIMILAR].flatMap((table) => names.map((name) => table[name]));
  for (const candidate of [...names, ...standIns]) {
    if (!candidate) continue;
    const found = families.find((family) => squash(family) === candidate);
    if (found) return found;
  }
  return null;
}

/**
 * The installed font files that saving these annotations needs, read from disk. Fonts that
 * cannot be read are left out; their text falls back to the standard font of its family.
 */
export async function loadAnnotationFonts(annotations: Annotation[]): Promise<FontFiles> {
  const pieces: TextPiece[] = [];
  for (const annotation of annotations) {
    if (annotation.kind !== "text" && annotation.kind !== "textEdit") continue;
    const text =
      annotation.text + (annotation.kind === "textEdit" ? (annotation.originalText ?? "") : "");
    pieces.push({ text, format: textFormat(annotation) });
  }
  return loadTextFonts(pieces);
}

/** Text to be written and the font settings it is written with. */
export interface TextPiece {
  text: string;
  format: Pick<TextFormatting, "font" | "fontFace" | "fallbackFace" | "bold" | "italic">;
}

/**
 * The font files text needs when saved: the chosen installed font, and the bundled fonts for
 * Bangla and other letters it may lack.
 */
export async function loadTextFonts(pieces: TextPiece[]): Promise<FontFiles> {
  const wanted = new Map<string, { face: string; bold: boolean; italic: boolean }>();
  const want = (face: string, bold: boolean, italic: boolean) =>
    wanted.set(fontFileKey(face, bold, italic), { face, bold, italic });
  for (const { text, format } of pieces) {
    const bold = format.bold ?? false;
    const italic = format.italic ?? false;
    if (format.fontFace) want(format.fontFace, bold, italic);
    if (format.fallbackFace) want(format.fallbackFace, bold, italic);
    // Bangla and other letters the chosen font may lack are written in the bundled fonts.
    for (const family of fallbackFamilies(text, format.font ?? "sans")) {
      want(family, bold, italic);
    }
  }
  const files: FontFiles = {};
  for (const [key, { face }] of wanted) {
    const bytes = documentFontBytes(face);
    // "OTTO": PostScript outlines, see below.
    if (bytes) files[key] = { bytes, subset: bytes[0] !== 0x4f };
  }
  if (wanted.size === 0 || !isDesktop()) return files;
  const list = await loadSystemFonts();
  for (const [key, { face, bold, italic }] of wanted) {
    if (isDocumentFont(face)) continue;
    const found = pickFace(list, face, bold, italic);
    if (!found) continue;
    try {
      const buffer = await invoke<ArrayBuffer>("read_font", {
        path: found.path,
        index: found.index,
      });
      // Subsetting keeps files small; PostScript-outline fonts are embedded whole, which
      // pdf-lib handles more reliably.
      files[key] = { bytes: new Uint8Array(buffer), subset: !found.cff };
    } catch {
      // Not readable: the standard font is used instead.
    }
  }
  return files;
}
