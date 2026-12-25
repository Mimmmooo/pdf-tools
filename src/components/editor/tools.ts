import type {
  FontFamily,
  TextAlign,
  TextAnnotation,
  TextEditAnnotation,
  TextFormatting,
} from "../../lib/annotations";
import { textFormat } from "../../lib/annotations";
import type { EraserMode } from "../../lib/eraser";
import { isDocumentFont } from "../../lib/documentFonts";

export type EditTool =
  | "select"
  | "editText"
  | "text"
  | "highlight"
  | "underline"
  | "strikeout"
  | "pen"
  | "eraser"
  | "rectangle"
  | "ellipse"
  | "line"
  | "arrow"
  | "note";

export interface ToolStyle {
  color: string;
  /** An installed font family, or null for the standard font in `font`. */
  fontFace: string | null;
  /** Stroke width in points (pen and shapes). */
  width: number;
  /** Font size in points (added and replaced text). */
  fontSize: number;
  font: FontFamily;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  align: TextAlign;
  /** Fill behind added text, or null for none. For replaced text, the cover colour. */
  background: string | null;
  /** Line spacing of added text boxes, as a multiple of the font size. */
  lineHeight: number;
  /** Extra space between letters, in points. */
  letterSpacing: number;
  /** The eraser takes away whole items, or only the part it moves over. */
  eraser?: EraserMode;
}

/** Tools whose text can be formatted from the toolbar. */
export const TEXT_TOOLS: ReadonlySet<EditTool> = new Set<EditTool>(["text", "editText"]);

const TEXT_DEFAULTS = {
  font: "sans",
  fontFace: null,
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  align: "left",
  background: null,
  lineHeight: 1.2,
  letterSpacing: 0,
} as const satisfies Partial<ToolStyle>;

/** The toolbar style that shows an existing text item's formatting. */
export function styleFromText(annotation: TextAnnotation | TextEditAnnotation): Partial<ToolStyle> {
  const format = textFormat(annotation);
  return { ...format, color: annotation.color, fontSize: annotation.fontSize };
}

/** Fields a style change can set on added or replaced text. */
export type TextChanges = TextFormatting & { color?: string; fontSize?: number };

/** The part of a style change that applies to a text item. */
export function textChanges(
  annotation: TextAnnotation | TextEditAnnotation,
  change: Partial<ToolStyle>,
): TextChanges {
  const next: TextChanges = {};
  for (const key of [
    "color",
    "fontSize",
    "font",
    "fontFace",
    "bold",
    "italic",
    "underline",
    "strike",
    "align",
    "background",
    "lineHeight",
    "letterSpacing",
  ] as const) {
    if (change[key] === undefined) continue;
    // Replaced text always keeps a cover; "no fill" there means the page as it is.
    if (key === "background" && annotation.kind === "textEdit") {
      next.background = change.background ?? annotation.pageColor ?? "#ffffff";
    } else {
      (next as Record<string, unknown>)[key] = change[key];
    }
  }
  // A font taken from the PDF has one fixed style: bold or italic comes from its full look-alike.
  if (
    (change.bold !== undefined || change.italic !== undefined) &&
    change.fontFace === undefined &&
    isDocumentFont(annotation.fontFace)
  ) {
    next.fontFace = annotation.fallbackFace ?? null;
  }
  return next;
}

export type TextCase = "upper" | "lower" | "title" | "sentence";

export const TEXT_CASES: Array<{ value: TextCase; label: string }> = [
  { value: "upper", label: "UPPERCASE" },
  { value: "lower", label: "lowercase" },
  { value: "title", label: "Title Case" },
  { value: "sentence", label: "Sentence case" },
];

/** The text with its letter case changed. */
export function applyTextCase(text: string, mode: TextCase): string {
  if (mode === "upper") return text.toLocaleUpperCase();
  const lower = text.toLocaleLowerCase();
  if (mode === "lower") return lower;
  if (mode === "title")
    return lower.replace(
      /(^|[\s([{"'“‘-])(\p{L})/gu,
      (_, a: string, b: string) => a + b.toLocaleUpperCase(),
    );
  return lower.replace(
    /(^\s*|[.!?]\s+)(\p{L})/gu,
    (_, a: string, b: string) => a + b.toLocaleUpperCase(),
  );
}

/** Tools that mark selected text; the page's text layer must receive the mouse for them. */
export const MARKUP_TOOLS: ReadonlySet<EditTool> = new Set<EditTool>([
  "highlight",
  "underline",
  "strikeout",
]);
export const STROKE_TOOLS: ReadonlySet<EditTool> = new Set<EditTool>([
  "pen",
  "rectangle",
  "ellipse",
  "line",
  "arrow",
]);

export const DEFAULT_TOOL_STYLES: Record<EditTool, ToolStyle> = {
  select: { color: "#111111", width: 2, fontSize: 14, ...TEXT_DEFAULTS },
  editText: { color: "#000000", width: 2, fontSize: 12, ...TEXT_DEFAULTS },
  text: { color: "#111111", width: 2, fontSize: 14, ...TEXT_DEFAULTS },
  highlight: { color: "#ffd400", width: 2, fontSize: 14, ...TEXT_DEFAULTS },
  underline: { color: "#1f6feb", width: 2, fontSize: 14, ...TEXT_DEFAULTS },
  strikeout: { color: "#e5484d", width: 2, fontSize: 14, ...TEXT_DEFAULTS },
  pen: { color: "#e5484d", width: 2, fontSize: 14, ...TEXT_DEFAULTS },
  eraser: { color: "#111111", width: 10, eraser: "part", fontSize: 14, ...TEXT_DEFAULTS },
  rectangle: { color: "#1f6feb", width: 2, fontSize: 14, ...TEXT_DEFAULTS },
  ellipse: { color: "#1f6feb", width: 2, fontSize: 14, ...TEXT_DEFAULTS },
  line: { color: "#111111", width: 2, fontSize: 14, ...TEXT_DEFAULTS },
  arrow: { color: "#111111", width: 2, fontSize: 14, ...TEXT_DEFAULTS },
  note: { color: "#ffd84d", width: 2, fontSize: 14, ...TEXT_DEFAULTS },
};

export const SWATCHES = [
  "#111111",
  "#6b7280",
  "#ffffff",
  "#e5484d",
  "#f76b15",
  "#ffd400",
  "#30a46c",
  "#1f6feb",
  "#8e4ec6",
];
/** Paper colours for sticky notes (soft enough to read dark text on). */
export const NOTE_COLORS = ["#ffd84d", "#ffb871", "#ff9ec2", "#97e3a5", "#93cbff", "#cdb4ff"];
/** Widths of the pen and of shapes' lines, in points, as stops of their slider. */
export const STROKE_WIDTHS = [
  0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 10, 12, 14, 16, 18, 20, 24, 28, 32,
];
/** Widths of the eraser, in points. */
export const ERASER_SIZES = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 35, 40, 50, 60, 80];
export const FONT_SIZES = [
  6, 7, 8, 9, 10, 10.5, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 26, 28, 32, 36, 40, 44, 48, 54, 60,
  66, 72, 80, 96,
];
/** Line spacing choices for added text boxes. */
export const LINE_SPACINGS = [
  { value: 1, label: "Single (1.0)" },
  { value: 1.15, label: "1.15" },
  { value: 1.2, label: "Normal (1.2)" },
  { value: 1.5, label: "1.5" },
  { value: 2, label: "Double (2.0)" },
  { value: 2.5, label: "2.5" },
  { value: 3, label: "3.0" },
];
/** Letter spacing choices, in points. */
export const LETTER_SPACINGS = [
  { value: -1, label: "Very tight" },
  { value: -0.5, label: "Tight" },
  { value: 0, label: "Normal" },
  { value: 0.5, label: "Loose" },
  { value: 1, label: "Wide" },
  { value: 2, label: "Very wide" },
  { value: 4, label: "Spaced out" },
];
/** Fills behind added text. */
export const TEXT_BACKGROUNDS = ["#ffffff", "#fff3a3", "#d7f5dc", "#dbeafe", "#fde2e4", "#f1f5f9"];

export const TOOL_HINTS: Record<EditTool, string> = {
  select:
    "Click anything on the page: text, pictures, drawings or notes. Drag to move, Delete to remove. Drag over empty space to select several.",
  editText:
    "Click a word to replace it, or drag over several words or lines to change them together. It keeps the original style; change font, size or colour above.",
  text: "Click where the new text should start, then type. Format it with the controls above.",
  highlight: "Select text on the page to highlight it.",
  underline: "Select text on the page to underline it.",
  strikeout: "Select text on the page to strike it out.",
  pen: "Draw freehand with the mouse, pen or trackpad.",
  eraser:
    "Drag over pen drawings, shapes, highlights or added pictures to erase the part you move over.",
  rectangle: "Drag to draw a rectangle.",
  ellipse: "Drag to draw an ellipse.",
  line: "Drag to draw a line.",
  arrow: "Drag to draw an arrow.",
  note: "Click to place a sticky note and type. Click an existing note to open it.",
};
