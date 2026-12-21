import type { Box } from "../annotations";
import type { OcrLine } from "./ocrLines";

/**
 * Where a line stands on the page, whichever way it runs: from (x, y), the foot of its start, it
 * goes `angle` degrees counterclockwise and is `size` tall.
 */
export interface Frame {
  x: number;
  y: number;
  size: number;
  angle: number;
  /** Where each word begins and ends along the line. */
  spans: Array<[from: number, to: number]>;
}

interface Point {
  x: number;
  y: number;
}

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Rounded, so that lines of one page that run alike have the same angle. */
export const roundAngle = (degrees: number) =>
  (((Math.round(degrees * 10) % 3600) + 3600) % 3600) / 10;

/** How far an angle is from level, whichever way: from 0 to 180. */
export const offLevel = (angle = 0) => Math.min(angle % 360, 360 - (angle % 360));

export function frameOf(line: OcrLine): Frame {
  const { angle = 0, frame, words } = line;
  if (frame) return { ...frame, angle };
  const [x1, y1, x2, y2] = line.box;
  const along = (from: (box: Box) => [number, number]) => words.map(({ box }) => from(box));
  switch (angle) {
    case 90:
      return {
        angle,
        x: x2,
        y: y1,
        size: x2 - x1,
        spans: along((box) => [box[1] - y1, box[3] - y1]),
      };
    case 180:
      return {
        angle,
        x: x2,
        y: y2,
        size: y2 - y1,
        spans: along((box) => [x2 - box[2], x2 - box[0]]),
      };
    case 270:
      return {
        angle,
        x: x1,
        y: y2,
        size: x2 - x1,
        spans: along((box) => [y2 - box[3], y2 - box[1]]),
      };
    default:
      return {
        angle,
        x: x1,
        y: y1,
        size: y2 - y1,
        spans: along((box) => [box[0] - x1, box[2] - x1]),
      };
  }
}

/** The point `along` a line and `up` from its foot. */
export function pointOn({ x, y, angle }: Omit<Frame, "spans" | "size">, along: number, up: number) {
  const [cos, sin] = [Math.cos(radians(angle)), Math.sin(radians(angle))];
  return { x: x + along * cos - up * sin, y: y + along * sin + up * cos };
}

/** Where a line that goes on after another begins, along that one; nothing when it does not. */
export function goesOnAt(line: OcrLine, next: OcrLine | undefined): number | undefined {
  if (!next || (line.angle ?? 0) !== (next.angle ?? 0)) return undefined;
  const [one, two] = [frameOf(line), frameOf(next)];
  const [cos, sin] = [Math.cos(radians(one.angle)), Math.sin(radians(one.angle))];
  const [dx, dy] = [two.x - one.x, two.y - one.y];
  const along = dx * cos + dy * sin;
  const up = dy * cos - dx * sin;
  const shared = Math.min(one.size, up + two.size) - Math.max(0, up);
  const end = one.spans[one.spans.length - 1]?.[1] ?? 0;
  return shared > Math.min(one.size, two.size) * 0.5 && along >= end - 1 ? along : undefined;
}

/** Turned by more than this, the box around a word is much larger than the word. */
const LEANING = 20;

/**
 * Lines turned by `degrees` counterclockwise around a point that then lies at `to`. Their boxes
 * stay upright: around the turned words, or as large as before on a page that leans a little.
 */
export function turnLines(
  lines: OcrLine[],
  degrees: number,
  around: Point,
  to = around,
): OcrLine[] {
  const [cos, sin] = [Math.cos(radians(degrees)), Math.sin(radians(degrees))];
  const turned = (x: number, y: number): [number, number] => {
    const [dx, dy] = [x - around.x, y - around.y];
    return [to.x + dx * cos - dy * sin, to.y + dx * sin + dy * cos];
  };
  const [c, s] = Math.abs(degrees) <= LEANING ? [1, 0] : [Math.abs(cos), Math.abs(sin)];
  const turnedBox = ([x1, y1, x2, y2]: Box): Box => {
    const [x, y] = turned((x1 + x2) / 2, (y1 + y2) / 2);
    const [wide, high] = [(x2 - x1) * c + (y2 - y1) * s, (x2 - x1) * s + (y2 - y1) * c];
    return [x - wide / 2, y - high / 2, x + wide / 2, y + high / 2];
  };
  return lines.map((line) => {
    const { angle, ...own } = frameOf(line);
    const [x, y] = turned(own.x, own.y);
    const words = line.words.map((word) => ({ ...word, box: turnedBox(word.box) }));
    const box: Box = [
      Math.min(...words.map((word) => word.box[0])),
      Math.min(...words.map((word) => word.box[1])),
      Math.max(...words.map((word) => word.box[2])),
      Math.max(...words.map((word) => word.box[3])),
    ];
    const [, baseline] = turned((line.box[0] + line.box[2]) / 2, line.baseline);
    const now = roundAngle(angle + degrees);
    const isLevel = offLevel(now) <= LEANING;
    return {
      ...line,
      words,
      box,
      x: box[0],
      width: isLevel ? box[2] - box[0] : line.width,
      baseline: isLevel ? baseline : box[1],
      angle: now,
      frame: { ...own, x, y },
    };
  });
}
