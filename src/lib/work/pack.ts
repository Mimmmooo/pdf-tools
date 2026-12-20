import type { Annotation } from "../annotations";
import type { DocumentSnapshot, PdfDocumentEntry } from "../../store/documentStore";

/**
 * Open documents as they are kept on disk. Steps share most of what they hold, so each PDF,
 * annotation, picture and font is stored once, as a numbered part, and only new parts are written.
 */
export type Part = Uint8Array | string | object;

interface KeptStep {
  label: string;
  at: number;
  /** Part with the PDF. */
  bytes: number;
  /** Parts with the annotations. */
  items: number[];
}

export interface KeptWork {
  id: string;
  name: string;
  path: string | null;
  /** Tells whether the file on disk is still the one this work belongs to. */
  fingerprint: string;
  /** Has changes that were not exported. */
  dirty: boolean;
  /** Was open in a tab. */
  open: boolean;
  changed: number;
  /** All steps, oldest first, and the one shown. */
  steps: KeptStep[];
  current: number;
  /** Fonts taken from the PDF that its annotations use. */
  fonts: Array<{ face: string; label: string; part: number }>;
}

export interface KeptFont {
  face: string;
  label: string;
  bytes: Uint8Array;
}

/** Strings longer than this (pictures) are parts of their own: moving a picture keeps one copy. */
const LONG = 4096;

const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function mapStrings(value: unknown, change: (text: string) => unknown): unknown {
  if (typeof value === "string") return change(value);
  if (Array.isArray(value)) {
    return typeof value[0] === "number" ? value : value.map((item) => mapStrings(item, change));
  }
  if (!isPlain(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, mapStrings(item, change)]),
  );
}

function putStrings(value: unknown, part: (key: number) => unknown): unknown {
  if (Array.isArray(value)) {
    return typeof value[0] === "number" ? value : value.map((item) => putStrings(item, part));
  }
  if (!isPlain(value)) return value;
  if (typeof value.$part === "number") return part(value.$part);
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, putStrings(item, part)]),
  );
}

/** Remembers which parts of one document are stored already. */
export class WorkPacker {
  private readonly keys = new Map<unknown, number>();
  /** The long strings an annotation uses. */
  private readonly uses = new Map<number, number[]>();
  private next = 1;

  pack(
    doc: PdfDocumentEntry,
    fingerprint: string,
    open: boolean,
    fontOf: (face: string) => KeptFont | undefined,
  ): { work: KeptWork; added: Map<number, Part>; removed: number[] } {
    const added = new Map<number, Part>();
    const used = new Set<number>();
    const keep = (value: Part, stored: () => Part = () => value): number => {
      let key = this.keys.get(value);
      if (key === undefined) {
        key = this.next++;
        this.keys.set(value, key);
        added.set(key, stored());
      }
      used.add(key);
      return key;
    };
    const keepItem = (item: Annotation) => {
      const strings: number[] = [];
      const key = keep(item, () => {
        const stored = mapStrings(item, (text) => {
          if (text.length <= LONG) return text;
          const part = keep(text);
          strings.push(part);
          return { $part: part };
        });
        return stored as object;
      });
      if (strings.length > 0) this.uses.set(key, strings);
      this.uses.get(key)?.forEach((part) => used.add(part));
      return key;
    };

    const states: DocumentSnapshot[] = [...doc.history, doc, ...[...doc.future].reverse()];
    const faces = new Set<string>();
    const steps = states.map(({ bytes, annotations, step }) => {
      for (const item of annotations) {
        if ("fontFace" in item && item.fontFace) faces.add(item.fontFace);
        if ("fallbackFace" in item && item.fallbackFace) faces.add(item.fallbackFace);
      }
      return { ...step, bytes: keep(bytes), items: annotations.map(keepItem) };
    });
    const fonts = [...faces].flatMap((face) => {
      const font = fontOf(face);
      return font ? [{ face, label: font.label, part: keep(font.bytes) }] : [];
    });

    const removed: number[] = [];
    for (const [value, key] of this.keys) {
      if (used.has(key)) continue;
      this.keys.delete(value);
      this.uses.delete(key);
      removed.push(key);
    }
    const { id, name, path, dirty } = doc;
    return {
      work: {
        id,
        name,
        path,
        fingerprint,
        dirty,
        open,
        changed: Date.now(),
        steps,
        current: doc.history.length,
        fonts,
      },
      added,
      removed,
    };
  }
}

/** The document and its fonts from what was kept. Throws when a part is missing. */
export function unpackWork(
  work: KeptWork,
  parts: ReadonlyMap<number, Part>,
): { doc: PdfDocumentEntry; fonts: KeptFont[] } {
  const part = (key: number): Part => {
    const value = parts.get(key);
    if (value === undefined) throw new Error(`Part ${key} of the kept work is missing.`);
    return value;
  };
  const items = new Map<number, Annotation>();
  const item = (key: number): Annotation => {
    let value = items.get(key);
    if (!value) {
      value = putStrings(part(key), part) as Annotation;
      items.set(key, value);
    }
    return value;
  };
  const states = work.steps.map(
    (step): DocumentSnapshot => ({
      bytes: part(step.bytes) as Uint8Array,
      annotations: step.items.map(item),
      step: { label: step.label, at: step.at },
    }),
  );
  const current = states[work.current];
  if (!current) throw new Error("The kept work has no current step.");
  return {
    doc: {
      id: work.id,
      name: work.name,
      path: work.path,
      fingerprint: work.fingerprint,
      dirty: work.dirty,
      restored: true,
      ...current,
      history: states.slice(0, work.current),
      future: states.slice(work.current + 1).reverse(),
    },
    fonts: work.fonts.map(({ face, label, part: key }) => ({
      face,
      label,
      bytes: part(key) as Uint8Array,
    })),
  };
}

/** Short summary of a file's contents, to see whether it is still the same file. */
export function fingerprint(bytes: Uint8Array): string {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let index = 0; index < bytes.length; index += 1) {
    a = Math.imul(a ^ bytes[index], 0x01000193);
    b = Math.imul((b ^ bytes[index]) + ((b << 5) | (b >>> 27)), 0x85ebca6b);
  }
  return [bytes.length, a >>> 0, b >>> 0].map((value) => value.toString(36)).join("-");
}
