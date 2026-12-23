import type { Pixels } from "../pageColors";

/**
 * A line struck through text joins all its letters into one spot of ink, which is then no line of
 * text at all. Such lines are taken away before reading, all but where a stroke of a letter
 * crosses them. Underlines and the borders of tables, with letters on one side only, stay.
 */

/** Darker than this is ink (as in `pieces.ts`). */
const INK = 150;
/** A struck line is at least this long, in pixels: longer than any letter of text. */
const SHORTEST = 40;
/** And at least this many times as long as it is thick. */
const LONG = 10;
/** Thicker than this is a bar, not a line. */
const THICKEST = 6;
/** Large letters have thick lines through them: this thick, if strokes cross them in many places. */
const THICKEST_CROSSED = 16;
/** Of its length, at least this much has letters both above and below it. */
const THROUGH = 0.35;
/** And for a thick line, at least this much has a stroke going on above and below it. */
const CROSSED = 0.1;
/**
 * Strokes it crosses, at least: a line through a word crosses several letters. The strokes of one
 * letter on a page that is turned, such as the bar of a "$", cross two or three.
 */
const FEWEST_CROSSINGS = 5;
/** Of the letters' ink beside a thick line, at least this share is on its thinner side. */
const BALANCED = 0.4;

interface Band {
  top: number;
  bottom: number;
  from: number;
  to: number;
}

/** Takes the lines struck through text out of the picture (dark letters on white). */
export function withoutStrikes({ data, width, height }: Pixels & { data: Uint8ClampedArray }) {
  const isInk = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height && data[(y * width + x) * 4] < INK;
  const open: Band[] = [];
  const done: Band[] = [];
  for (let y = 0; y < height; y += 1) {
    const runs: Array<[number, number]> = [];
    for (let x = 0; x < width; x += 1) {
      if (!isInk(x, y)) continue;
      const from = x;
      while (x < width && isInk(x, y)) x += 1;
      if (x - from >= SHORTEST) runs.push([from, x - 1]);
    }
    const going: Band[] = [];
    for (const [from, to] of runs) {
      const band = open.find(
        (one) =>
          // A row of short runs below a line is its soft edge or letters: the line ends there.
          Math.min(one.to, to) - Math.max(one.from, from) >=
          0.8 * Math.max(one.to - one.from, to - from),
      );
      if (band) {
        open.splice(open.indexOf(band), 1);
        going.push({
          ...band,
          bottom: y,
          from: Math.max(band.from, from),
          to: Math.min(band.to, to),
        });
      } else {
        going.push({ top: y, bottom: y, from, to });
      }
    }
    done.push(...open);
    open.length = 0;
    open.push(...going);
  }
  done.push(...open);
  for (const band of done) {
    const thick = band.bottom - band.top + 1;
    const length = band.to - band.from + 1;
    if (thick > THICKEST_CROSSED || length < SHORTEST || length < thick * LONG) continue;
    if (!isStruckThrough(band, thick, isInk)) continue;
    const goesOn = (x: number) => ({
      up: isInk(x, band.top - 1) && isInk(x, band.top - 2),
      down: isInk(x, band.bottom + 1) && isInk(x, band.bottom + 2),
    });
    let crossed = 0;
    let crossings = 0;
    for (let x = band.from; x <= band.to; x += 1) {
      const { up, down } = goesOn(x);
      if (!(up && down)) continue;
      crossed += 1;
      const before = goesOn(x - 1);
      if (x === band.from || !(before.up && before.down)) crossings += 1;
    }
    if (crossings < FEWEST_CROSSINGS) continue;
    // The top line of Bangla letters is thick too, with all of its letters on one side.
    if (thick > THICKEST && (crossed < length * CROSSED || !isBalanced(band, thick, isInk))) {
      continue;
    }
    for (let x = band.from; x <= band.to; x += 1) {
      // A stroke of a letter goes on above or below the line: it stays whole.
      const { up, down } = goesOn(x);
      if (up || down) continue;
      // With the soft edges of the line, which would join the letters as well.
      for (let y = band.top - 1; y <= band.bottom + 1; y += 1) {
        if (y < 0 || y >= height) continue;
        const at = (y * width + x) * 4;
        data[at] = data[at + 1] = data[at + 2] = 255;
      }
    }
  }
}

/** Whether letters stand both above and below the line along much of it. */
function isStruckThrough(
  { top, bottom, from, to }: Band,
  thick: number,
  isInk: (x: number, y: number) => boolean,
) {
  const reach = Math.max(4, thick * 3);
  let both = 0;
  for (let x = from; x <= to; x += 1) {
    let above = false;
    let below = false;
    for (let step = 2; step <= reach && !(above && below); step += 1) {
      above ||= isInk(x, top - step);
      below ||= isInk(x, bottom + step);
    }
    if (above && below) both += 1;
  }
  return both >= (to - from + 1) * THROUGH;
}

/** Whether about as much of the letters is above the line as below it. */
function isBalanced(
  { top, bottom, from, to }: Band,
  thick: number,
  isInk: (x: number, y: number) => boolean,
) {
  const reach = thick * 3;
  let above = 0;
  let below = 0;
  for (let x = from; x <= to; x += 1) {
    for (let step = 1; step <= reach; step += 1) {
      if (isInk(x, top - step)) above += 1;
      if (isInk(x, bottom + step)) below += 1;
    }
  }
  return Math.min(above, below) >= Math.max(above, below) * BALANCED;
}

/** A line is this many times longer than the usual height of letters, at least. */
const RULE_LENGTH = 5;
/** And no thicker, on average, than this share of that height (or 3 pixels). */
const RULE_THICK = 0.25;

/**
 * Takes out lines standing on their own, far longer than letters are high: the sides of a sheet
 * of paper on a photo, lines between columns. They join the lines of text they pass near into
 * one, and are read as "1" or "|".
 */
export function withoutRules({ data, width, height }: Pixels & { data: Uint8ClampedArray }) {
  const label = new Int32Array(width * height);
  const parent = [0];
  const rootOf = (id: number) => {
    while (parent[id] !== id) id = parent[id] = parent[parent[id]];
    return id;
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = y * width + x;
      if (data[at * 4] >= INK) continue;
      let id = 0;
      for (const other of [
        x > 0 ? label[at - 1] : 0,
        y > 0 && x > 0 ? label[at - width - 1] : 0,
        y > 0 ? label[at - width] : 0,
        y > 0 && x < width - 1 ? label[at - width + 1] : 0,
      ]) {
        if (other === 0) continue;
        const root = rootOf(other);
        if (id === 0) id = root;
        else if (root !== id) parent[root] = id;
      }
      if (id === 0) id = parent.push(parent.length) - 1;
      label[at] = id;
    }
  }
  const spots = new Map<number, { x0: number; y0: number; x1: number; y1: number; ink: number }>();
  for (let at = 0; at < label.length; at += 1) {
    if (label[at] === 0) continue;
    const id = (label[at] = rootOf(label[at]));
    const [x, y] = [at % width, (at / width) | 0];
    const spot = spots.get(id);
    if (!spot) spots.set(id, { x0: x, y0: y, x1: x, y1: y, ink: 1 });
    else {
      spot.x0 = Math.min(spot.x0, x);
      spot.x1 = Math.max(spot.x1, x);
      spot.y1 = y;
      spot.ink += 1;
    }
  }
  const heights = [...spots.values()]
    .map(({ y0, y1 }) => y1 - y0 + 1)
    .filter((high) => high >= 4)
    .sort((a, b) => a - b);
  // Too few letters to know how high they are.
  if (heights.length < 20) return;
  const usual = heights[heights.length >> 1];
  const rules = new Set<number>();
  for (const [id, { x0, y0, x1, y1, ink }] of spots) {
    const length = Math.hypot(x1 - x0 + 1, y1 - y0 + 1);
    if (length > usual * RULE_LENGTH && ink / length <= Math.max(3, usual * RULE_THICK)) {
      rules.add(id);
    }
  }
  if (rules.size === 0) return;
  const lines = new Map<number, ReturnType<typeof lineOf>>();
  for (const id of rules) lines.set(id, lineOf(spots.get(id)!, id, label, width));
  for (let at = 0; at < label.length; at += 1) {
    const id = label[at];
    if (!rules.has(id)) continue;
    const line = lines.get(id);
    if (line && !line.isOn(at % width, (at / width) | 0)) continue;
    data[at * 4] = data[at * 4 + 1] = data[at * 4 + 2] = 255;
  }
}

/** Of its length, at least this much of a line is in the rows (or columns) it runs along. */
const ALONG = 0.5;

/**
 * Where a level line runs, so that letters touching it, such as the tails of "p" and "g" on an
 * underline, stay. Nothing for a line at a slant: all of it goes.
 */
function lineOf(
  { x0, y0, x1, y1 }: { x0: number; y0: number; x1: number; y1: number },
  id: number,
  label: Int32Array,
  width: number,
) {
  const across = x1 - x0 >= y1 - y0;
  const [from, to] = across ? [y0, y1] : [x0, x1];
  const length = across ? x1 - x0 + 1 : y1 - y0 + 1;
  const counts = new Array<number>(to - from + 1).fill(0);
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      if (label[y * width + x] === id) counts[(across ? y : x) - from] += 1;
    }
  }
  const full = counts.flatMap((count, at) => (count >= length * ALONG ? [from + at] : []));
  if (full.length === 0) return undefined;
  // With a soft edge on each side.
  const [first, last] = [full[0] - 1, full[full.length - 1] + 1];
  const has = (x: number, y: number) =>
    x >= x0 && x <= x1 && y >= y0 && y <= y1 && label[y * width + x] === id;
  return {
    isOn(x: number, y: number) {
      const [at, along] = across ? [y, x] : [x, y];
      if (at < first || at > last) return false;
      // A stroke that goes on past the line is a letter's.
      const beyond = (step: number) => (across ? has(along, step) : has(step, along));
      return !(beyond(first - 1) && beyond(first - 2)) && !(beyond(last + 1) && beyond(last + 2));
    },
  };
}
