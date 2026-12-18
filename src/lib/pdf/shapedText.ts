import type { PDFFont } from "pdf-lib";

/**
 * Text drawn with the positions the font gives each letter shape.
 *
 * pdf-lib writes the shapes of a word one after the other, each as wide as the shape itself.
 * Bangla fonts such as Noto Sans Bengali place vowel signs, র-ফলা and other marks with
 * extra positions (moved left, right, up or down onto the letter they belong to); without them
 * the marks land beside the letter. These helpers write the shapes with those positions, as a
 * PDF "TJ" array (sideways moves) and text rise (up and down moves).
 */

interface Layout {
  glyphs: Array<{ id: number; advanceWidth: number }>;
  positions: Array<{ xAdvance: number; xOffset: number; yOffset: number }>;
}

interface SubsetEmbedder {
  font: { unitsPerEm: number; layout(text: string, features?: unknown): Layout };
  fontFeatures?: unknown;
  subset: { includeGlyph(glyph: unknown): number };
  glyphs: unknown[];
  glyphIdMap: Map<number, number>;
  glyphCache: { invalidate(): void };
}

/** A run of shapes at one height: `rise` in text space, `items` the inside of a TJ array. */
export interface ShapedRun {
  rise: number;
  items: string;
}

export interface Shaped {
  runs: ShapedRun[];
  /** Width at the size, without letter spacing. */
  width: number;
  /** Number of shapes drawn, each of which gets the letter spacing. */
  count: number;
}

const fmt = (value: number) => {
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? "0" : String(rounded);
};

/** pdf-lib's writer for a font embedded from a file with only its used letters, if it is one. */
function subsetEmbedder(font: PDFFont): SubsetEmbedder | null {
  const embedder = (font as unknown as { embedder?: Partial<SubsetEmbedder> }).embedder;
  if (
    !embedder?.font ||
    typeof embedder.font.layout !== "function" ||
    !embedder.subset ||
    !Array.isArray(embedder.glyphs) ||
    !(embedder.glyphIdMap instanceof Map) ||
    !embedder.glyphCache
  ) {
    return null;
  }
  return embedder as SubsetEmbedder;
}

/**
 * Shape text in a font and add its shapes to the font's subset, as pdf-lib's own encodeText
 * does. Null for fonts pdf-lib writes whole or standard fonts: those are drawn as before.
 */
export function shapeText(font: PDFFont, text: string, size: number): Shaped | null {
  const embedder = subsetEmbedder(font);
  if (!embedder) return null;
  const layout = embedder.font.layout(text, embedder.fontFeatures);
  const perEm = embedder.font.unitsPerEm || 1000;
  // TJ numbers are thousandths of the font size; a positive number moves left.
  const toTJ = 1000 / perEm;
  const runs: ShapedRun[] = [];
  let width = 0;
  let pending = 0;
  layout.glyphs.forEach((glyph, index) => {
    const position = layout.positions[index] ?? {
      xAdvance: glyph.advanceWidth,
      xOffset: 0,
      yOffset: 0,
    };
    const id = embedder.subset.includeGlyph(glyph);
    embedder.glyphs[id - 1] = glyph;
    embedder.glyphIdMap.set(glyph.id, id);
    const rise = (position.yOffset * size) / perEm;
    let run = runs[runs.length - 1];
    if (!run || Math.abs(run.rise - rise) > 1e-6) {
      // The move after the last shape of a run ends that run.
      if (run && Math.abs(pending) > 1e-6) run.items += ` ${fmt(pending)}`;
      pending = 0;
      run = { rise, items: "" };
      runs.push(run);
    }
    // Move to where the shape sits, draw it, then on to where the next one starts.
    const before = pending - position.xOffset * toTJ;
    if (Math.abs(before) > 1e-6) run.items += `${run.items ? " " : ""}${fmt(before)}`;
    run.items += `${run.items ? " " : ""}<${id.toString(16).toUpperCase().padStart(4, "0")}>`;
    pending = (position.xOffset - (position.xAdvance - glyph.advanceWidth)) * toTJ;
    width += (position.xAdvance * size) / perEm;
  });
  const last = runs[runs.length - 1];
  if (last && Math.abs(pending) > 1e-6) last.items += ` ${fmt(pending)}`;
  embedder.glyphCache.invalidate();
  return { runs, width, count: layout.glyphs.length };
}

/** Content stream operators that show shaped text from the current text position. */
export function shapedOperators(shaped: Shaped): string {
  const raised = shaped.runs.some((run) => run.rise !== 0);
  const shows = shaped.runs.map(
    (run) => `${raised ? `${fmt(run.rise)} Ts ` : ""}[${run.items}] TJ`,
  );
  return raised ? `${shows.join(" ")} 0 Ts` : shows.join(" ");
}
