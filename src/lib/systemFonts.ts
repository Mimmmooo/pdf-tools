import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { fontFileKey, textFormat } from "./annotations";
import type { Annotation, FontFiles } from "./annotations";
import { isDesktop } from "./platform";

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

/** Installed font family names, for the font menu. */
export function useSystemFontFamilies(): string[] {
  const [families, setFamilies] = useState<string[]>(() => fontFamilies(cachedSystemFonts()));
  useEffect(() => {
    let cancelled = false;
    void loadSystemFonts().then((list) => {
      if (!cancelled) setFamilies(fontFamilies(list));
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return families;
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
};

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
  for (const candidate of [base, ALIASES[stripped] ?? stripped]) {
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
  const wanted = new Map<string, { face: string; bold: boolean; italic: boolean }>();
  for (const annotation of annotations) {
    if (annotation.kind !== "text" && annotation.kind !== "textEdit") continue;
    const format = textFormat(annotation);
    if (!format.fontFace) continue;
    wanted.set(fontFileKey(format.fontFace, format.bold, format.italic), {
      face: format.fontFace,
      bold: format.bold,
      italic: format.italic,
    });
  }
  if (wanted.size === 0 || !isDesktop()) return {};
  const list = await loadSystemFonts();
  const files: FontFiles = {};
  for (const [key, { face, bold, italic }] of wanted) {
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
