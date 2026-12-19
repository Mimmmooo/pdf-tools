/**
 * Parts of a page that only make sense as a picture in a document: formulas built up over several
 * heights (fractions, sums with limits, roots) and drawings such as charts. Pure functions.
 */
import type { PageShape } from "./pageShapes";

export interface Area {
  x: number;
  /** Bottom edge. */
  y: number;
  width: number;
  height: number;
}

interface Placed {
  text: string;
  x: number;
  y: number;
  width: number;
  size: number;
  /** Set in a font for formulas. */
  math?: boolean;
}

/** Fonts that programs use for formulas. */
const MATH_FONT =
  /(^|\+)(CM(MI|SY|EX|BSY|MIB)|MS[AB]M|LMMath|LMRoman.*Math|rsfs|eu[fsr]m|wasy|stmary|MT-?(Extra|MI|SY)|MTExtra|Euclid|txsy|txmi|txex|pxsy|pxmi|pxex|zptmcm)|math/i;

export const isMathFont = (name: string | undefined): boolean => MATH_FONT.test(name ?? "");

/** Fonts of TeX whose large signs hang below the line they are written on. */
const HANGING_FONT = /(^|\+)(CM(EX|SY|BSY)|MTEX|txex|pxex)/i;

/** The baseline of a sign as other text would have it. */
export const levelledBaseline = (
  text: string,
  fontName: string | undefined,
  y: number,
  size: number,
): number =>
  HANGING_FONT.test(fontName ?? "") && (TALL_SIGN.test(text) || /CMEX|txex|pxex/i.test(fontName!))
    ? y - size * 0.76
    : y;

/** Signs that stand over or around other parts of a formula. */
const TALL_SIGN = /[∑∏∐∫∬∭∮⋃⋂⋁⋀√]/;

/** Ordinary words; the names of functions are part of a formula. */
const FUNCTIONS =
  /^(sin|cos|tan|cot|sec|csc|log|exp|lim|max|min|sup|inf|arg|det|dim|ker|mod|gcd|softmax|argmax|argmin|sinh|cosh|tanh|arcsin|arccos|arctan|relu|head|attention|multihead|concat|where|and|for|with|otherwise|bleu|ffn)$/i;

const right = (item: Area) => item.x + item.width;
const top = (item: Area) => item.y + item.height;
const areaOf = (piece: Placed): Area => ({
  x: piece.x,
  y: piece.y - piece.size * 0.25,
  width: piece.width,
  height: piece.size * 1.05,
});
const join = (a: Area, b: Area): Area => {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  return {
    x,
    y,
    width: Math.max(right(a), right(b)) - x,
    height: Math.max(top(a), top(b)) - y,
  };
};
const overlap = (a: Area, b: Area, slack = 0) =>
  a.x < right(b) + slack && b.x < right(a) + slack && a.y < top(b) + slack && b.y < top(a) + slack;

const inside = (piece: Placed, area: Area) => {
  const x = piece.x + piece.width / 2;
  const y = piece.y + piece.size * 0.3;
  return x >= area.x && x <= right(area) && y >= area.y && y <= top(area);
};

/** What stands over and under a bar, if it is about as wide as the bar: a fraction. */
function fractionParts<P extends Placed>(pieces: P[], bar: Area): { upper: P[]; lower: P[] } {
  const near = (piece: P, above: boolean) => {
    const middle = piece.x + piece.width / 2;
    const gap = above ? piece.y - bar.y : bar.y - (piece.y + piece.size * 0.7);
    return (
      middle > bar.x - 2 && middle < right(bar) + 2 && gap > -piece.size * 0.25 && gap < piece.size
    );
  };
  const words = pieces.filter((piece) => piece.text.trim() && piece.width > 0);
  const upper = words.filter((piece) => near(piece, true));
  const lower = words.filter((piece) => near(piece, false) && !upper.includes(piece));
  const within = [...upper, ...lower].every(
    (piece) => piece.x >= bar.x - 4 && piece.x + piece.width <= right(bar) + 4,
  );
  return within ? { upper, lower } : { upper: [], lower: [] };
}

/** Formulas on lines of their own that text alone cannot show. `bars` are thin horizontal lines. */
export function findFormulas(pieces: Placed[], bars: Area[]): Area[] {
  const words = pieces.filter((piece) => piece.text.trim() && piece.width > 0);
  if (!words.some((piece) => piece.math || TALL_SIGN.test(piece.text))) return [];
  const seeds: Area[] = [];
  for (const bar of bars) {
    if (bar.width < 4 || bar.width > 320) continue;
    const { upper, lower } = fractionParts(words, bar);
    if (upper.length && lower.length && [...upper, ...lower].some((item) => item.math)) {
      seeds.push([...upper, ...lower].map(areaOf).reduce(join, bar));
    }
  }
  for (const piece of words) {
    if (TALL_SIGN.test(piece.text) && piece.math) seeds.push(areaOf(piece));
  }

  const found: Area[] = [];
  for (const seed of seeds) {
    if (found.some((area) => overlap(area, seed))) continue;
    let area = seed;
    const members = new Set<Placed>();
    for (let changed = true; changed; ) {
      changed = false;
      for (const piece of words) {
        if (members.has(piece)) continue;
        const box = areaOf(piece);
        const level = Math.min(top(box), top(area)) - Math.max(box.y, area.y);
        const gap = Math.max(box.x - right(area), area.x - right(box));
        const number = /^\(\d+(\.\d+)*\)$/.test(piece.text.trim());
        // Signs above and below (limits) are close; the rest is on the same line.
        if (
          (level > box.height * 0.35 && (gap < piece.size * 3 || number)) ||
          (piece.math && gap <= 0 && level > -piece.size * 0.25)
        ) {
          members.add(piece);
          area = join(area, box);
          changed = true;
        }
      }
      for (const bar of bars) {
        if (bar.width <= 320 && overlap(bar, area) && join(area, bar).width > area.width + 0.5) {
          area = join(area, bar);
          changed = true;
        }
      }
    }
    const texts = [...members].map((piece) => piece.text).join(" ");
    const prose = texts.match(/\p{L}{3,}/gu)?.filter((word) => !FUNCTIONS.test(word)).length ?? 0;
    // Within a sentence the formula stays text, so the sentence can still be edited.
    if (prose > 2 || area.height > 260 || members.size < 3) continue;
    found.push({ x: area.x - 2, y: area.y - 1, width: area.width + 4, height: area.height + 2 });
  }
  return found;
}

/**
 * Fractions within a sentence, written on one line (1/√d), so the sentence stays text. Returns
 * the pieces with each fraction as one piece, and the bars that are not part of one.
 */
export function flattenFractions<P extends Placed, B extends Area>(
  pieces: P[],
  bars: B[],
): { pieces: P[]; bars: B[] } {
  let result = pieces;
  const used = new Set<B>();
  for (const bar of bars) {
    if (bar.width < 3 || bar.width > 160) continue;
    const { upper, lower } = fractionParts(result, bar);
    if (!upper.length || !lower.length || ![...upper, ...lower].some((item) => item.math)) continue;
    used.add(bar);
    const members = new Set<P>([...upper, ...lower]);
    const read = (part: P[]) =>
      [...part]
        .sort((a, b) => a.x - b.x)
        .map((piece) => piece.text.trim())
        .join("");
    const wrap = (text: string) => (/[+\-−=·×/ ]/.test(text) ? `(${text})` : text);
    // The sentence around it gives the line and the size.
    const beside = result.find(
      (piece) =>
        !members.has(piece) &&
        piece.text.trim() &&
        Math.abs(piece.y + piece.size * 0.25 - bar.y) < piece.size * 0.3 &&
        (Math.abs(piece.x + piece.width - bar.x) < piece.size * 3 ||
          Math.abs(piece.x - right(bar)) < piece.size * 3),
    );
    const size = beside?.size ?? Math.max(...[...members].map((piece) => piece.size));
    const fraction: P = {
      ...upper[0],
      text: `${wrap(read(upper))}/${wrap(read(lower))}`,
      x: bar.x,
      width: bar.width,
      y: beside?.y ?? bar.y - size * 0.25,
      size,
    };
    const at = result.indexOf([...members][0]);
    result = result.flatMap((piece, index) =>
      index === at ? [fraction] : members.has(piece) ? [] : [piece],
    );
  }
  return { pieces: result, bars: bars.filter((bar) => !used.has(bar)) };
}

/** Charts and other drawings made of lines and curves. */
export function findDrawings(
  shapes: PageShape[],
  pieces: Placed[],
  taken: Area[],
  page: { width: number; height: number },
): Area[] {
  const pageArea = page.width * page.height;
  const parts = shapes.filter(
    (shape) =>
      shape.width * shape.height < pageArea * 0.6 &&
      // Rules between paragraphs and columns would tie everything together.
      !(shape.free === 0 && (shape.width > page.width * 0.6 || shape.height > page.height * 0.6)) &&
      !taken.some((area) => overlap(shape, area)),
  );
  if (parts.length > 20000 || !parts.some((shape) => shape.free > 0)) return [];
  interface Cluster extends Area {
    free: number;
    count: number;
  }
  let clusters: Cluster[] = [];
  for (const part of parts) {
    let merged: Cluster = { ...part, count: 1 };
    const apart: Cluster[] = [];
    for (const cluster of clusters) {
      if (overlap(cluster, merged, 10)) {
        merged = {
          ...join(cluster, merged),
          free: cluster.free + merged.free,
          count: cluster.count + merged.count,
        };
      } else apart.push(cluster);
    }
    clusters = [...apart, merged];
  }
  return clusters
    .filter((cluster) => {
      if (cluster.width < 24 || cluster.height < 12 || cluster.free < 8) return false;
      if (cluster.width * cluster.height > pageArea * 0.8) return false;
      const labels = pieces.filter((piece) => piece.text.trim() && inside(piece, cluster));
      const letters = labels.reduce((sum, piece) => sum + piece.text.trim().length, 0);
      const ink = labels.reduce((sum, piece) => sum + piece.width * piece.size, 0);
      // A box with rounded corners around text is not a drawing.
      return letters <= 400 && ink < cluster.width * cluster.height * 0.3;
    })
    .map((cluster) => {
      // Labels at the edge of a chart belong to it.
      let area: Area = cluster;
      for (const piece of pieces) {
        const box = areaOf(piece);
        if (piece.text.trim().length <= 12 && cluster.height > 60 && overlap(box, cluster, 8)) {
          area = join(area, box);
        }
      }
      return { x: area.x - 1, y: area.y - 1, width: area.width + 2, height: area.height + 2 };
    });
}

/** The pieces that are not part of any of the areas. */
export const withoutAreas = <P extends Placed>(pieces: P[], areas: Area[]): P[] =>
  areas.length ? pieces.filter((piece) => !areas.some((area) => inside(piece, area))) : pieces;
