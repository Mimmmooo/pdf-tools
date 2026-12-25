import type { Box } from "../../lib/annotations";
import type { TextRun } from "./textRuns";

/** A word of a line of the page: its text, and where its letters start and end, in points. */
export interface RunWord {
  text: string;
  x: number;
  end: number;
}

/** A letter as the page draws it, along its line, in points. */
export interface DrawnLetter {
  x: number;
  end: number;
  text: string;
  /** A space between words, which belongs to none of them. */
  space: boolean;
}

/** Words chosen in one line of the page: `from` to `to`, counted from 0. */
export interface LinePart {
  run: TextRun;
  from: number;
  to: number;
}

/** Letters further apart than this, in ems, belong to different words. */
const WORD_GAP = 0.2;

const wordsOfText = (text: string) => text.split(/\s+/).filter(Boolean);

/**
 * The words of a line, placed by the letters the page draws for it. Gives null when the letters
 * cannot be told apart into those words, such as joined Bangla letters drawn out of order.
 */
export function wordsOfLetters(
  text: string,
  drawn: readonly DrawnLetter[],
  fontSize: number,
): RunWord[] | null {
  const words = wordsOfText(text);
  const letters = drawn.filter((letter) => !letter.space && letter.text.trim());
  if (words.length === 0 || letters.length === 0) return null;
  const sorted = [...letters].sort((a, b) => a.x - b.x);
  // The same letters as the text, one after another: each word takes as many as it has.
  if (sorted.map((letter) => letter.text).join("") === words.join("")) {
    const placed: RunWord[] = [];
    let at = 0;
    for (const word of words) {
      let taken = "";
      const first = sorted[at];
      let last = first;
      while (taken.length < word.length && at < sorted.length) {
        last = sorted[at];
        taken += last.text;
        at += 1;
      }
      if (taken !== word) break;
      placed.push({ text: word, x: first.x, end: Math.max(last.end, last.x) });
    }
    if (placed.length === words.length) return placed;
  }
  // Else the letters in groups: split at spaces and wide gaps, one group for each word.
  const groups: Array<{ x: number; end: number }> = [];
  let open = false;
  for (const letter of [...drawn].sort((a, b) => a.x - b.x)) {
    if (letter.space || !letter.text.trim()) {
      open = false;
      continue;
    }
    const group = groups[groups.length - 1];
    if (open && group && letter.x - group.end <= fontSize * WORD_GAP) {
      group.end = Math.max(group.end, letter.end, letter.x);
    } else {
      groups.push({ x: letter.x, end: Math.max(letter.end, letter.x) });
      open = true;
    }
  }
  if (groups.length === words.length) {
    return words.map((word, index) => ({ text: word, ...groups[index] }));
  }
  return wordsByBlanks(words, drawn, fontSize);
}

/**
 * Words told apart by the letters that read as nothing, as joined Bangla letters and spaces both
 * do in some PDFs: the spaces are as many as the gaps between the words, or else those with more
 * room after them, as in filled lines.
 */
function wordsByBlanks(
  words: readonly string[],
  drawn: readonly DrawnLetter[],
  fontSize: number,
): RunWord[] | null {
  const sorted = [...drawn].sort((a, b) => a.x - b.x);
  const blanks = sorted.flatMap((letter, index) => (letter.text.trim() ? [] : [index]));
  const wanted = words.length - 1;
  if (wanted <= 0 || blanks.length < wanted) return null;
  const roomAfter = (index: number) =>
    index + 1 < sorted.length ? sorted[index + 1].x - sorted[index].end : Infinity;
  const spaces =
    blanks.length === wanted
      ? blanks
      : blanks.filter((index) => roomAfter(index) > fontSize * 0.04);
  if (spaces.length !== wanted) return null;
  const placed: Array<{ x: number; end: number }> = [];
  let open: { x: number; end: number } | null = null;
  sorted.forEach((letter, index) => {
    if (spaces.includes(index)) {
      if (open) placed.push(open);
      open = null;
    } else if (open) open.end = Math.max(open.end, letter.end, letter.x);
    else open = { x: letter.x, end: Math.max(letter.end, letter.x) };
  });
  if (open) placed.push(open);
  if (placed.length !== words.length) return null;
  return words.map((text, index) => ({ text, ...placed[index] }));
}

/** The word at `x` along a line, or the nearest one. */
export function wordAt(words: readonly RunWord[], x: number): number {
  let best = 0;
  let distance = Infinity;
  words.forEach((word, index) => {
    const away = x < word.x ? word.x - x : x > word.end ? x - word.end : 0;
    if (away < distance) {
      best = index;
      distance = away;
    }
  });
  return best;
}

/** A line cut where chosen words start and end. */
export interface Cut {
  /** The line in pieces, for telling which letters belong to the chosen words: each piece
   * reaches to the middle of the gaps around it. */
  pieces: TextRun[];
  /** The piece of the chosen words, as one of `pieces`. */
  chosen: TextRun;
  /** Where the chosen words stand themselves. */
  shown: { x: number; width: number; box: Box };
}

/** Line `run` cut so that its words `from` to `to` are a piece of their own. */
export function cutRun(run: TextRun, words: readonly RunWord[], from: number, to: number): Cut {
  const [, bottom, , top] = run.box;
  const pad = Math.max(1, run.x - run.box[0]);
  const lineEnd = run.x + run.width;
  const left = from > 0 ? (words[from - 1].end + words[from].x) / 2 : run.x;
  const right = to < words.length - 1 ? (words[to].end + words[to + 1].x) / 2 : lineEnd;
  const x = words[from].x;
  const end = words[to].end;
  const shownBox: Box = [x - pad, bottom, end + pad, top];
  const piece = (first: number, last: number, start: number, stop: number, box: Box): TextRun => ({
    ...run,
    text: words
      .slice(first, last + 1)
      .map((word) => word.text)
      .join(" "),
    x: start,
    width: Math.max(0, stop - start),
    box,
    pieces: undefined,
    words: words.slice(first, last + 1),
  });
  const chosen = piece(from, to, left, right, [
    Math.min(left, shownBox[0]),
    bottom,
    Math.max(right, shownBox[2]),
    top,
  ]);
  const pieces = [
    ...(from > 0 ? [piece(0, from - 1, run.x, left, [run.box[0], bottom, left, top])] : []),
    chosen,
    ...(to < words.length - 1
      ? [piece(to + 1, words.length - 1, right, lineEnd, [right, bottom, run.box[2], top])]
      : []),
  ];
  return { pieces, chosen, shown: { x, width: end - x, box: shownBox } };
}

/** Whether two lines stand on the same baseline. */
const sameLine = (a: TextRun, b: TextRun) =>
  Math.abs(a.baseline - b.baseline) < Math.min(a.fontSize, b.fontSize) * 0.3;

/** Reading order: from the top down, and from left to right in a line. */
const beforeInReading = (a: TextRun, b: TextRun) =>
  sameLine(a, b) ? a.x < b.x : a.baseline > b.baseline;

/**
 * The words chosen from one word to another, in reading order: the rest of the first line, the
 * lines between them in the same column, and the start of the last line. `count` gives how many
 * words a line has; 0 when they are not known, and then the whole line is chosen.
 */
export function partsBetween(
  anchor: { run: TextRun; word: number },
  focus: { run: TextRun; word: number },
  runs: readonly TextRun[],
  count: (run: TextRun) => number,
): LinePart[] {
  const whole = (run: TextRun): LinePart => ({ run, from: 0, to: Math.max(0, count(run) - 1) });
  if (anchor.run === focus.run) {
    if (!count(anchor.run)) return [whole(anchor.run)];
    return [
      {
        run: anchor.run,
        from: Math.min(anchor.word, focus.word),
        to: Math.max(anchor.word, focus.word),
      },
    ];
  }
  const [first, last] = beforeInReading(anchor.run, focus.run) ? [anchor, focus] : [focus, anchor];
  const left = Math.min(first.run.box[0], last.run.box[0]);
  const right = Math.max(first.run.box[2], last.run.box[2]);
  const between = runs.filter((run) => {
    if (run === first.run || run === last.run) return false;
    if (run.box[2] <= left || run.box[0] >= right) return false;
    return beforeInReading(first.run, run) && beforeInReading(run, last.run);
  });
  const ordered = between.sort((a, b) => (beforeInReading(a, b) ? -1 : 1));
  const start = count(first.run) ? { ...whole(first.run), from: first.word } : whole(first.run);
  const end = count(last.run) ? { ...whole(last.run), to: last.word } : whole(last.run);
  return [start, ...ordered.map(whole), end];
}

/** Parts on the same baseline together, as the lines of a passage, from the top down. */
export function linesOfParts<P extends { run: TextRun }>(parts: readonly P[]): P[][] {
  const lines: P[][] = [];
  for (const part of parts) {
    const line = lines.find((other) => sameLine(other[0].run, part.run));
    if (line) line.push(part);
    else lines.push([part]);
  }
  for (const line of lines) line.sort((a, b) => a.run.x - b.run.x);
  return lines.sort((a, b) => b[0].run.baseline - a[0].run.baseline);
}

/** Two sizes of letters that are the same size as far as the eye can tell. */
const sameSize = (a: number, b: number) => Math.abs(a - b) <= Math.max(a, b) * 0.15;

/**
 * Of the lines a drag went over, those that can be typed over as one passage: the most lines in
 * a row with letters of one size. A passage has one size of letters, so a heading above smaller
 * text would make all of it heading-sized and its lines run into each other. Lines of another
 * size stay as they are, to be changed on their own.
 */
export function sameSizeLines<P extends { run: TextRun }>(parts: P[]): P[] {
  const lines = linesOfParts(parts);
  if (lines.length < 2) return parts;
  const size = (index: number) => lines[index][0].run.fontSize;
  let best: [number, number] = [0, 1];
  let start = 0;
  for (let index = 1; index < lines.length; index += 1) {
    if (!sameSize(size(index), size(index - 1))) start = index;
    if (index + 1 - start > best[1] - best[0]) best = [start, index + 1];
  }
  return best[1] - best[0] === lines.length ? parts : lines.slice(best[0], best[1]).flat();
}

/** A line of a passage as the page has it. */
export interface PassageLine {
  /** Where its letters start and end, in points. */
  start: number;
  end: number;
  baseline: number;
  fontSize: number;
  /** Its text, as it is to be typed over. */
  text: string;
  /** How wide its first word is, in points. */
  firstWord: number;
  /** The gaps between its words, in points, when known. */
  gaps: number[];
}

/** How the lines of a passage stand, so that typed text can stand the same way. */
export interface PassageLayout {
  /** Whether each line ends its paragraph. */
  ends: boolean[];
  /** What comes between each line and the next in the text as typed. */
  joins: string[];
  place: PassagePlace;
}

/** Where the lines of replaced text stand (see `TextEditAnnotation`). */
export interface PassagePlace {
  x: number;
  lineGap: number;
  /** The width the lines fill; left out when they stand each in their own place. */
  wrap?: number;
  flowAlign?: "center" | "right" | "justify";
  indent?: number;
  hang?: number;
  paraIndent?: number;
  paraGap?: number;
  continues?: boolean;
  starts?: number[];
}

const median = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)] ?? 0;
};

/**
 * How a passage's lines stand: on the left with the first line indented or hanging, filled
 * from edge to edge, centred, or on the right; and where its paragraphs end. A line ends its
 * paragraph when the first word of the next one would have fit after it, or more room follows.
 */
export function passageLayout(lines: readonly PassageLine[]): PassageLayout {
  const size = median(lines.map((line) => line.fontSize));
  const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, size * 0.15);
  const steps = lines.slice(1).map((line, index) => lines[index].baseline - line.baseline);
  const usual = median(steps);
  const roomy = steps.map((step) => step > usual * 1.35);
  const lineGap = median(steps.filter((_, index) => !roomy[index])) || usual;
  const extra = steps.filter((_, index) => roomy[index]).map((step) => step - lineGap);
  const x = Math.min(...lines.map((line) => line.start));
  const right = Math.max(...lines.map((line) => line.end));
  const space = size * 0.25;
  const last = lines.length - 1;
  const ends = lines.map((line, index) => {
    const next = lines[index + 1];
    if (!next) return line.end < right - size;
    return roomy[index] || line.end + space + next.firstWord < right - Math.max(1, size * 0.15);
  });
  const joins = lines
    .slice(0, -1)
    .map((line, index) =>
      ends[index]
        ? "\n"
        : /\p{L}-$/u.test(line.text) && /^\p{L}/u.test(lines[index + 1].text)
          ? ""
          : " ",
    );
  const base = { x, lineGap };
  const opens = lines.map((_, index) => index > 0 && ends[index - 1]);
  const body = lines.filter((_, index) => index > 0 && !opens[index]);
  const firsts = lines.filter((_, index) => opens[index]);
  const edge = body[0]?.start;
  const leftAligned =
    body.every((line) => near(line.start, edge!)) &&
    firsts.every((line) => near(line.start, firsts[0].start));
  const middle = (line: PassageLine) => (line.start + line.end) / 2;
  const centred =
    !lines.every((line) => near(line.start, lines[0].start)) &&
    lines.every((line) => near(middle(line), middle(lines[0])));
  if (centred) return { ends, joins, place: { ...base, wrap: right - x, flowAlign: "center" } };
  if (leftAligned) {
    const filled = lines.filter((_, index) => !ends[index]);
    const wide = (line: PassageLine) =>
      line.gaps.length > 0 && median(line.gaps) > space * 1.25 && near(line.end, right);
    const justify =
      filled.length > 0 &&
      filled.every((line) => near(line.end, right)) &&
      (filled.length >= 2 || filled.some(wide));
    const place: PassagePlace = {
      ...base,
      wrap: right - x,
      ...(justify && { flowAlign: "justify" as const }),
      ...(lines[0].start - x > 0.5 && { indent: lines[0].start - x }),
      ...(edge !== undefined && edge - x > 0.5 && { hang: edge - x }),
      ...(firsts.length > 0 && { paraIndent: firsts[0].start - x }),
      ...(extra.length > 0 && {
        paraGap: extra.reduce((sum, value) => sum + value, 0) / extra.length,
      }),
      ...(justify && !ends[last] && { continues: true }),
    };
    return { ends, joins, place };
  }
  if (lines.every((line) => near(line.end, right))) {
    return { ends, joins, place: { ...base, wrap: right - x, flowAlign: "right" } };
  }
  // Lines that stand each in their own place keep their places, and their line breaks.
  return {
    ends: lines.map(() => true),
    joins: joins.map(() => "\n"),
    place: { ...base, starts: lines.map((line) => line.start - x) },
  };
}
