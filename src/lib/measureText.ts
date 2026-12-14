import { cssFontFamily, textLines } from "./annotations";
import type { TextFormat } from "./annotations";

export type Measurable = Pick<TextFormat, "font" | "bold" | "italic">;

let measureContext: CanvasRenderingContext2D | null | undefined;

/** Width of `text` in points, measured with the browser font that matches the PDF font. */
export function measureText(text: string, fontSize: number, format: Measurable): number {
  if (measureContext === undefined) {
    measureContext =
      typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
  }
  if (!measureContext) return text.length * fontSize * 0.55;
  const style = `${format.italic ? "italic " : ""}${format.bold ? "bold " : ""}`;
  measureContext.font = `${style}${fontSize}px ${cssFontFamily(format.font)}`;
  return measureContext.measureText(text).width;
}

export function textWidth(text: string, fontSize: number, format: Measurable): number {
  return Math.max(0, ...textLines(text).map((line) => measureText(line, fontSize, format)));
}
