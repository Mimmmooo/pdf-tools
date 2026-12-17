import { describe, expect, it } from "vitest";
import {
  annotationBounds,
  fontFamilyFromCss,
  hexToRgb,
  hitTest,
  isMeaningful,
  lineBaseline,
  mergeLineBoxes,
  simplifyStroke,
  translateAnnotation,
} from "../src/lib/annotations";
import type { Annotation, ShapeAnnotation } from "../src/lib/annotations";

const line: Annotation = {
  id: "l",
  page: 1,
  kind: "line",
  color: "#000000",
  width: 2,
  from: [0, 0],
  to: [100, 0],
};
const box: ShapeAnnotation = {
  id: "r",
  page: 1,
  kind: "rectangle",
  color: "#000000",
  width: 2,
  from: [50, 50],
  to: [10, 10],
};
const text: Annotation = {
  id: "t",
  page: 2,
  kind: "text",
  color: "#000000",
  x: 10,
  y: 100,
  fontSize: 10,
  text: "one\ntwo",
  width: 30,
};

describe("annotation geometry", () => {
  it("computes bounds for shapes and multi-line text", () => {
    expect(annotationBounds(box)).toEqual([9, 9, 51, 51]);
    expect(annotationBounds(text)).toEqual([10, 76, 40, 100]);
  });

  it("moves every kind of annotation", () => {
    expect(translateAnnotation(box, 5, -5)).toMatchObject({ from: [55, 45], to: [15, 5] });
    expect(translateAnnotation(text, 1, 2)).toMatchObject({ x: 11, y: 102 });
    const ink: Annotation = {
      id: "i",
      page: 1,
      kind: "ink",
      color: "#000000",
      width: 1,
      strokes: [[0, 0, 10, 10]],
    };
    expect(translateAnnotation(ink, 2, 3)).toMatchObject({ strokes: [[2, 3, 12, 13]] });
  });

  it("hit-tests the topmost annotation on the right page", () => {
    expect(hitTest([box, line], 1, [30, 1], 2)?.id).toBe("l");
    expect(hitTest([box, line], 1, [30, 30], 2)?.id).toBe("r");
    expect(hitTest([box, line], 1, [300, 300], 2)).toBeUndefined();
    expect(hitTest([text], 1, [20, 90], 2)).toBeUndefined();
    expect(hitTest([text], 2, [20, 90], 2)?.id).toBe("t");
  });

  it("merges selected text boxes into one box per line", () => {
    const merged = mergeLineBoxes([
      [10, 100, 50, 112],
      [52, 100, 90, 112],
      [10, 80, 60, 92],
      [0, 0, 0, 0],
    ]);
    expect(merged).toEqual([
      [10, 100, 90, 112],
      [10, 80, 60, 92],
    ]);
  });

  it("drops points that are too close together but keeps the end", () => {
    expect(simplifyStroke([0, 0, 0.1, 0.1, 0.2, 0.2, 5, 5, 5.1, 5.1])).toEqual([
      0, 0, 5, 5, 5.1, 5.1,
    ]);
  });

  it("ignores clicks that did not draw anything", () => {
    expect(isMeaningful({ ...box, to: [51, 51] })).toBe(false);
    expect(isMeaningful(box)).toBe(true);
    expect(isMeaningful({ ...text, text: "   " } as Annotation)).toBe(false);
  });

  it("converts colours, fonts and baselines", () => {
    expect(hexToRgb("#ff8000")).toEqual([1, 128 / 255, 0]);
    expect(hexToRgb("nope")).toEqual([0, 0, 0]);
    expect(fontFamilyFromCss("monospace")).toBe("mono");
    expect(fontFamilyFromCss("sans-serif")).toBe("sans");
    expect(fontFamilyFromCss("serif")).toBe("serif");
    expect(lineBaseline(100, 10, 1)).toBeCloseTo(79);
  });
});
