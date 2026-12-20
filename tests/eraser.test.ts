import { describe, expect, it, vi } from "vitest";
import type { InkAnnotation } from "../src/lib/annotations";
import { eraseInk } from "../src/lib/eraser";
import { finishTyping, onFinishTyping } from "../src/lib/pendingTyping";

const ink = (...strokes: number[][]): InkAnnotation => ({
  id: "i",
  page: 1,
  kind: "ink",
  color: "#000000",
  width: 2,
  strokes,
});

describe("the eraser", () => {
  it("cuts out the part it moves over", () => {
    const left = eraseInk(ink([0, 0, 100, 0]), [50, -20], [50, 20], 9, "part");
    expect(left?.strokes).toHaveLength(2);
    // 9 points and half the line's width to each side.
    expect(left!.strokes[0][2]).toBeCloseTo(40, 3);
    expect(left!.strokes[1][0]).toBeCloseTo(60, 3);
    expect(left!.strokes[1].slice(2)).toEqual([100, 0]);
  });

  it("does not miss a line between two quick mouse positions", () => {
    const left = eraseInk(ink([0, 0, 100, 0]), [30, -500], [30, 500], 4, "part");
    expect(left?.strokes).toHaveLength(2);
  });

  it("shortens a line at its end and keeps the corners elsewhere", () => {
    const left = eraseInk(ink([0, 0, 50, 0, 50, 50]), [50, 50], [50, 50], 9, "part");
    expect(left!.strokes).toHaveLength(1);
    expect(left!.strokes[0].slice(0, 4)).toEqual([0, 0, 50, 0]);
    expect(left!.strokes[0][5]).toBeCloseTo(40, 3);
  });

  it("takes whole lines, and only those it touches", () => {
    const drawing = ink([0, 0, 100, 0], [0, 50, 100, 50]);
    expect(eraseInk(drawing, [50, 1], [50, 1], 2, "line")?.strokes).toEqual([[0, 50, 100, 50]]);
  });

  it("leaves nothing of a line or dot it covers, and others untouched", () => {
    expect(eraseInk(ink([0, 0, 10, 0]), [-5, 0], [15, 0], 5, "part")).toBeNull();
    expect(eraseInk(ink([5, 5]), [5, 6], [5, 6], 5, "part")).toBeNull();
    const far = ink([0, 0, 10, 0]);
    expect(eraseInk(far, [0, 80], [50, 80], 5, "part")).toBe(far);
  });
});

describe("text being typed", () => {
  it("is finished on request, until its page is gone", () => {
    const finish = vi.fn();
    const stop = onFinishTyping(finish);
    finishTyping();
    stop();
    finishTyping();
    expect(finish).toHaveBeenCalledTimes(1);
  });
});
