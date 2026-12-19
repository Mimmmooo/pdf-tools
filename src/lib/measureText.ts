import { cssFontStack, fitScale, textFormat, textLines } from "./annotations";
import type { TextAnnotation, TextEditAnnotation, TextFormat } from "./annotations";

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

/** How far the first baseline lies below the top of a text field, in points. */
export function baselineDepth(
  fontSize: number,
  format: Measurable & Pick<TextFormat, "lineHeight">,
): number {
  const line = fontSize * format.lineHeight;
  // Sets the font of the measuring canvas. Large, as some browsers round these to whole pixels.
  const size = 100;
  measureText("x", size, format);
  const metrics = measureContext?.measureText("x");
  if (!metrics?.fontBoundingBoxAscent) return (line + fontSize * 0.7) / 2;
  const { fontBoundingBoxAscent: above, fontBoundingBoxDescent: below } = metrics;
  return line / 2 + ((above - below) / 2) * (fontSize / size);
}

export function textWidth(text: string, fontSize: number, format: Measurable): number {
  return Math.max(0, ...textLines(text).map((line) => measureText(line, fontSize, format)));
}

/** Width and height of the letters themselves at 1 pt, from the highest to the lowest. */
export function measureInk(
  text: string,
  font: TextFormat["font"],
): { width: number; height: number } {
  const size = 100;
  const width = measureText(text, size, { font, bold: false, italic: false }) / size;
  const ink = measureContext?.measureText(text);
  if (!ink) return { width, height: 0.9 };
  return { width, height: (ink.actualBoundingBoxAscent + ink.actualBoundingBoxDescent) / size };
}

/** The item with the width of its text measured again. */
export function withTextWidth<T extends TextAnnotation | TextEditAnnotation>(annotation: T): T {
  const format = textFormat(annotation);
  const natural = textWidth(annotation.text, annotation.fontSize, format);
  if (annotation.kind === "text") return { ...annotation, width: natural };
  const original = measureText(
    annotation.originalText ?? annotation.text,
    annotation.fontSize,
    format,
  );
  return { ...annotation, width: natural * fitScale(annotation.fitWidth, original) };
}
