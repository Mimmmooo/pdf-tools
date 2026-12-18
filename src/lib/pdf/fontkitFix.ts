/**
 * Fixes for two faults in fontkit, the font reader pdf-lib uses to write text in supplied fonts.
 *
 * A hang. When a font replaces one letter shape with several ("multiple substitution", used by Bangla
 * fonts such as Tiro Bangla for joined letters like শ্র), fontkit then looks at the shapes it
 * just added with the same rule. A font whose rule matches its own output makes it add shapes
 * forever, and the app runs out of memory. Font engines such as HarfBuzz skip over the added
 * shapes; this does the same, by moving fontkit's position past them (also when a rule that
 * looks at the letters around ran the substitution).
 *
 * Broken letters. When fontkit copies the letters used into the saved PDF (a "subset"), it puts
 * their outlines one after the other and, for a small subset, records where each starts in
 * steps of two bytes. Many fonts (Noto Serif Bengali, Tiro Bangla, Noto Sans) store outlines of
 * odd length, so the recorded starts point into the middle of an outline and viewers draw
 * nothing, or the wrong shape. Each copied outline is padded to an even length.
 *
 * fontkit does not export the classes to fix, so they are reached through a loaded font and
 * fixed once for every font.
 */

interface GlyphIterator {
  index: number;
}

interface SubstitutionProcessor {
  glyphs: unknown[];
  glyphIterator: GlyphIterator;
  applyLookup(lookupType: number, table: unknown): boolean;
  applyLookupList(lookupRecords: unknown): boolean;
}

interface TrueTypeSubset {
  glyf?: Uint8Array[];
  loca?: unknown;
  offset: number;
  _addGlyph(gid: number): number;
}

const MULTIPLE_SUBSTITUTION = 2;
const FIXED = Symbol.for("pdf-studio.fontkit-multiple-substitution-fix");
const PADDED = Symbol.for("pdf-studio.fontkit-even-outlines-fix");

/** The letter-substitution step of a fontkit font, when it has one. */
function substitutionStep(font: unknown): SubstitutionProcessor | undefined {
  const layout = (font as { _layoutEngine?: { engine?: { GSUBProcessor?: unknown } } })
    ?._layoutEngine;
  return layout?.engine?.GSUBProcessor as SubstitutionProcessor | undefined;
}

/**
 * Fixes fontkit through a font it has read: a fontkit font, or a pdf-lib font embedded from a
 * file. Fonts without letter substitutions are left alone; the fix waits for one that has them.
 */
export function fixFontkit(font: unknown): void {
  const embedder = (font as { embedder?: { font?: unknown; subset?: unknown } })?.embedder;
  fixSubstitution(embedder?.font ?? font);
  if (embedder?.subset) fixSubset(embedder.subset);
}

function fixSubstitution(fontkitFont: unknown): void {
  const step = substitutionStep(fontkitFont);
  if (!step) return;
  const proto = Object.getPrototypeOf(step) as SubstitutionProcessor & { [FIXED]?: true };
  if (proto[FIXED]) return;
  const applyLookup = proto.applyLookup;
  proto.applyLookup = function (this: SubstitutionProcessor, lookupType, table) {
    const before = this.glyphs.length;
    const applied = applyLookup.call(this, lookupType, table);
    if (applied && lookupType === MULTIPLE_SUBSTITUTION) {
      this.glyphIterator.index += Math.max(0, this.glyphs.length - before);
    }
    return applied;
  };
  // A rule that depends on the letters around it can run the same substitution, and then puts
  // fontkit's position back where the rule started; move it past the added shapes again.
  const applyLookupList = proto.applyLookupList;
  proto.applyLookupList = function (this: SubstitutionProcessor, lookupRecords) {
    const before = this.glyphs.length;
    const applied = applyLookupList.call(this, lookupRecords);
    this.glyphIterator.index += Math.max(0, this.glyphs.length - before);
    return applied;
  };
  proto[FIXED] = true;
}

/** A copy of bytes one longer, of the same kind (fontkit's Buffer or a plain byte array). */
function padded(bytes: Uint8Array): Uint8Array {
  const kind = bytes.constructor as { alloc?: (size: number) => Uint8Array };
  const out =
    typeof kind.alloc === "function"
      ? kind.alloc(bytes.length + 1)
      : new Uint8Array(bytes.length + 1);
  out.set(bytes);
  return out;
}

function fixSubset(subset: unknown): void {
  const proto = Object.getPrototypeOf(subset) as TrueTypeSubset & { [PADDED]?: true };
  if (proto[PADDED] || typeof proto._addGlyph !== "function") return;
  const addGlyph = proto._addGlyph;
  proto._addGlyph = function (this: TrueTypeSubset, gid) {
    const index = addGlyph.call(this, gid);
    // Only the TrueType subset keeps outlines in a list with their starts (CFF fonts do not).
    const outline = this.loca && Array.isArray(this.glyf) ? this.glyf[index] : undefined;
    if (outline && outline.length % 2 === 1) {
      this.glyf![index] = padded(outline);
      this.offset += 1;
    }
    return index;
  };
  proto[PADDED] = true;
}
