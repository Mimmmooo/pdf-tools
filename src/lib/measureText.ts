import { cssFontStack, textLines } from "./annotations";
import type { TextFormat } from "./annotations";

export type Measurable = Pick<TextFormat, "font" | "bold" | "italic"> &
  Partial<Pick<TextFormat, "letterSpacing" | "fontFace">>;

let measureContext: CanvasRenderingContext2D | null | undefined;

/** Width of `text` in points, measured with the browser font that matches the PDF font. */
export function measureText(text: string, fontSize: number, format: Measurable): number {
  if (measureContext === undefined) {
    measureContext =
      typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
  }
  const spacing = (format.letterSpacing ?? 0) * [...text].length;
  if (!measureContext) return text.length * fontSize * 0.55 + spacing;
  const style = `${format.italic ? "italic " : ""}${format.bold ? "bold " : ""}`;
  measureContext.font = `${style}${fontSize}px ${cssFontStack(format)}`;
  return measureContext.measureText(text).width + spacing;
}

export function textWidth(text: string, fontSize: number, format: Measurable): number {
  return Math.max(0, ...textLines(text).map((line) => measureText(line, fontSize, format)));
}
