import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFString,
} from "pdf-lib";
import type { PDFObject, PDFPage } from "pdf-lib";

/**
 * Scripts such as Bangla draw a word with glyphs in another order than its letters (a vowel sign
 * drawn before its consonant). Office programs then write the real letters as /ActualText in a
 * marked-content span around the glyphs. pdf.js 4 reads only the glyphs, which gives garbled
 * words ("লেলাখা" for "লেখা"), so the spans are read here and their text used instead.
 */

/** Text that suggests a page needs its /ActualText: Indic scripts, or stray control characters. */
// eslint-disable-next-line no-control-regex -- control characters are what this looks for
export const needsActualText = (text: string) => /[\u0900-\u0DFF\u0000-\u0008]/.test(text);

export type Token =
  | { kind: "operator"; value: string }
  | { kind: "name"; value: string }
  | { kind: "string"; value: Uint8Array }
  | { kind: "number"; value: number }
  | { kind: "dict"; value: Map<string, Token> }
  | { kind: "other" };

const WHITESPACE = new Set([0, 9, 10, 12, 13, 32]);
const DELIMITERS = new Set([40, 41, 60, 62, 91, 93, 123, 125, 47, 37]);

/** A small reader of content stream tokens: what is needed to find marked content and text. */
export class ContentReader {
  private position = 0;

  constructor(private readonly bytes: Uint8Array) {}

  /** Where the next token is looked for, in bytes from the start. */
  get offset(): number {
    return this.position;
  }

  private skipSpace() {
    const { bytes } = this;
    while (this.position < bytes.length) {
      const byte = bytes[this.position];
      if (WHITESPACE.has(byte)) {
        this.position += 1;
      } else if (byte === 37) {
        // A comment, to the end of the line.
        while (this.position < bytes.length && bytes[this.position] !== 10) this.position += 1;
      } else {
        break;
      }
    }
  }

  private regular(): string {
    const { bytes } = this;
    const start = this.position;
    while (
      this.position < bytes.length &&
      !WHITESPACE.has(bytes[this.position]) &&
      !DELIMITERS.has(bytes[this.position])
    ) {
      this.position += 1;
    }
    return String.fromCharCode(...bytes.subarray(start, this.position));
  }

  private literal(): Uint8Array {
    const { bytes } = this;
    const out: number[] = [];
    let depth = 1;
    this.position += 1;
    while (this.position < bytes.length) {
      const byte = bytes[this.position++];
      if (byte === 92) {
        const next = bytes[this.position++];
        const escapes: Record<number, number> = { 110: 10, 114: 13, 116: 9, 98: 8, 102: 12 };
        if (next in escapes) out.push(escapes[next]);
        else if (next >= 48 && next <= 55) {
          let value = next - 48;
          for (let digit = 0; digit < 2; digit += 1) {
            const candidate = bytes[this.position];
            if (candidate < 48 || candidate > 55) break;
            value = value * 8 + candidate - 48;
            this.position += 1;
          }
          out.push(value & 255);
        } else if (next === 13 || next === 10) {
          if (next === 13 && bytes[this.position] === 10) this.position += 1;
        } else out.push(next);
      } else if (byte === 40) {
        depth += 1;
        out.push(byte);
      } else if (byte === 41) {
        depth -= 1;
        if (depth === 0) break;
        out.push(byte);
      } else out.push(byte);
    }
    return Uint8Array.from(out);
  }

  private hex(): Uint8Array {
    const { bytes } = this;
    this.position += 1;
    let digits = "";
    while (this.position < bytes.length && bytes[this.position] !== 62) {
      const character = String.fromCharCode(bytes[this.position++]);
      if (/[0-9a-f]/i.test(character)) digits += character;
    }
    this.position += 1;
    if (digits.length % 2) digits += "0";
    return Uint8Array.from(digits.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
  }

  /** The next token, or null at the end. Arrays are skipped whole. */
  next(): Token | null {
    this.skipSpace();
    const { bytes } = this;
    if (this.position >= bytes.length) return null;
    const byte = bytes[this.position];
    if (byte === 47) {
      this.position += 1;
      return { kind: "name", value: this.regular() };
    }
    if (byte === 40) return { kind: "string", value: this.literal() };
    if (byte === 60 && bytes[this.position + 1] === 60) {
      this.position += 2;
      const value = new Map<string, Token>();
      for (;;) {
        this.skipSpace();
        if (this.position >= bytes.length) break;
        if (bytes[this.position] === 62 && bytes[this.position + 1] === 62) {
          this.position += 2;
          break;
        }
        const key = this.next();
        const item = this.next();
        if (!key || !item) break;
        if (key.kind === "name") value.set(key.value, item);
      }
      return { kind: "dict", value };
    }
    if (byte === 60) return { kind: "string", value: this.hex() };
    if (byte === 91) {
      this.position += 1;
      for (;;) {
        this.skipSpace();
        if (this.position >= bytes.length) break;
        if (bytes[this.position] === 93) {
          this.position += 1;
          break;
        }
        if (!this.next()) break;
      }
      return { kind: "other" };
    }
    if (DELIMITERS.has(byte)) {
      this.position += 1;
      return { kind: "other" };
    }
    const word = this.regular();
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) return { kind: "number", value: Number(word) };
    if (word === "BI") this.skipInlineImage();
    return { kind: "operator", value: word };
  }

  /** Inline image data is binary: skip from "ID" to "EI". */
  private skipInlineImage() {
    const { bytes } = this;
    while (this.position < bytes.length) {
      const token = this.next();
      if (!token || (token.kind === "operator" && token.value === "ID")) break;
    }
    this.position += 1;
    while (this.position + 2 < bytes.length) {
      if (
        bytes[this.position] === 69 &&
        bytes[this.position + 1] === 73 &&
        WHITESPACE.has(bytes[this.position - 1]) &&
        (WHITESPACE.has(bytes[this.position + 2]) || this.position + 2 === bytes.length)
      ) {
        this.position += 2;
        return;
      }
      this.position += 1;
    }
    this.position = bytes.length;
  }
}

/** Text of a PDF string: UTF-16 with a byte order mark, or one byte per letter. */
export function decodePdfText(bytes: Uint8Array): string {
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    let text = "";
    for (let index = 2; index + 1 < bytes.length; index += 2) {
      text += String.fromCharCode((bytes[index] << 8) | bytes[index + 1]);
    }
    return text;
  }
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder().decode(bytes.subarray(3));
  }
  return String.fromCharCode(...bytes);
}

/**
 * The /ActualText of every marked-content span (BDC) in a content stream, in order, or null for
 * a span without one. `named` looks up property lists given by name.
 */
export function spanActualTexts(
  content: Uint8Array,
  named: (name: string) => string | null = () => null,
): Array<string | null> {
  const reader = new ContentReader(content);
  const texts: Array<string | null> = [];
  const operands: Token[] = [];
  for (let token = reader.next(); token; token = reader.next()) {
    if (token.kind !== "operator") {
      operands.push(token);
      continue;
    }
    if (token.value === "BDC") {
      const properties = operands.at(-1);
      if (properties?.kind === "dict") {
        const actual = properties.value.get("ActualText");
        texts.push(actual?.kind === "string" ? decodePdfText(actual.value) : null);
      } else if (properties?.kind === "name") {
        texts.push(named(properties.value));
      } else {
        texts.push(null);
      }
    }
    operands.length = 0;
  }
  return texts;
}

function pageContent(page: PDFPage): Uint8Array {
  const contents = page.node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray() : contents ? [contents] : [];
  const parts: Uint8Array[] = [];
  for (const item of streams) {
    const stream = page.doc.context.lookup(item);
    if (stream instanceof PDFRawStream) parts.push(decodePDFRawStream(stream).decode());
  }
  const total = parts.reduce((sum, part) => sum + part.length + 1, 0);
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
    joined[offset++] = 10;
  }
  return joined;
}

const textOf = (object: PDFObject | undefined): string | null =>
  object instanceof PDFString || object instanceof PDFHexString ? object.decodeText() : null;

/** Where the /ActualText spans of a page (from 0) come from. */
export interface ActualTextSource {
  page(index: number): Promise<Array<string | null> | null>;
}

/** Reads the /ActualText spans of a document's pages, loading it only once. */
export class ActualTextReader implements ActualTextSource {
  private document: Promise<PDFDocument | null> | null = null;

  constructor(private readonly bytes: Uint8Array) {}

  /** The spans of page `index` (from 0), or null when they cannot be read. */
  async page(index: number): Promise<Array<string | null> | null> {
    this.document ??= PDFDocument.load(this.bytes, {
      ignoreEncryption: true,
      updateMetadata: false,
      throwOnInvalidObject: false,
    }).catch(() => null);
    const document = await this.document;
    if (!document || index >= document.getPageCount()) return null;
    try {
      const page = document.getPage(index);
      const resources = page.node.Resources();
      const properties = resources?.lookupMaybe(PDFName.of("Properties"), PDFDict);
      return spanActualTexts(pageContent(page), (name) => {
        const list = properties?.lookupMaybe(PDFName.of(name), PDFDict);
        return textOf(list?.lookup(PDFName.of("ActualText")));
      });
    } catch {
      return null;
    }
  }
}

interface MarkedItem {
  type?: string;
  str?: string;
  transform?: number[];
  width?: number;
}

/**
 * Replace the glyphs inside each span that has an /ActualText with that text, given pdf.js text
 * content read with `includeMarkedContent`. Returns the text items only. When the spans do not
 * match the ones pdf.js saw (for example spans inside form XObjects), nothing is replaced.
 */
export function applyActualTexts<T extends MarkedItem>(
  items: T[],
  texts: Array<string | null> | null,
): T[] {
  const opened = items.filter((item) => item.type === "beginMarkedContentProps").length;
  const usable = texts !== null && texts.length === opened;
  const result: T[] = [];
  // For each open span: its actual text, and the first text item in it (which gets the text).
  const stack: Array<{ text: string | null; first: T | null }> = [];
  let spanIndex = 0;
  for (const item of items) {
    if (item.type === "beginMarkedContentProps" || item.type === "beginMarkedContent") {
      const text = item.type === "beginMarkedContentProps" && usable ? texts[spanIndex] : null;
      if (item.type === "beginMarkedContentProps") spanIndex += 1;
      // An outer span with actual text already covers everything inside.
      const covered = stack.some((span) => span.text !== null);
      stack.push({ text: covered ? null : text, first: null });
      continue;
    }
    if (item.type === "endMarkedContent") {
      stack.pop();
      continue;
    }
    if (item.type) continue;
    const span = [...stack].reverse().find((candidate) => candidate.text !== null);
    // pdf.js adds spaces of its own where glyphs are apart; they stay as they are.
    if (!span || !item.str?.trim()) {
      result.push(item);
      continue;
    }
    if (!span.first) {
      span.first = { ...item, str: span.text ?? "" };
      result.push(span.first);
    } else if (span.first.transform && item.transform) {
      // The span's text spans all its glyphs.
      const right = item.transform[4] + (item.width ?? 0);
      span.first.width = Math.max(span.first.width ?? 0, right - span.first.transform[4]);
    }
  }
  // Stray control characters (glyphs without letters) are dropped.
  for (const item of result) {
    // eslint-disable-next-line no-control-regex -- removing control characters
    if (item.str) item.str = item.str.replace(/[\u0000-\u0008\u000b\u000e-\u001f]/g, "");
  }
  return result;
}
