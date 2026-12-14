import type {
  FontFamily,
  TextAlign,
  TextAnnotation,
  TextEditAnnotation,
} from "../../lib/annotations";
import { textFormat } from "../../lib/annotations";

export type EditTool =
  | "select"
  | "editText"
  | "text"
  | "highlight"
  | "underline"
  | "strikeout"
  | "pen"
  | "rectangle"
  | "ellipse"
  | "line"
  | "arrow"
  | "note";

export interface ToolStyle {
  color: string;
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
}

/** Tools whose text can be formatted from the toolbar. */
export const TEXT_TOOLS: ReadonlySet<EditTool> = new Set<EditTool>(["text", "editText"]);

const TEXT_DEFAULTS = {
  font: "sans",
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  align: "left",
  background: null,
} as const satisfies Partial<ToolStyle>;

/** The toolbar style that shows an existing text item's formatting. */
export function styleFromText(annotation: TextAnnotation | TextEditAnnotation): Partial<ToolStyle> {
  const format = textFormat(annotation);
  return { ...format, color: annotation.color, fontSize: annotation.fontSize };
}

/** The part of a style change that applies to a text item. */
export function textChanges(
  annotation: TextAnnotation | TextEditAnnotation,
  change: Partial<ToolStyle>,
): Partial<TextAnnotation & TextEditAnnotation> {
  const next: Partial<TextAnnotation & TextEditAnnotation> = {};
  for (const key of [
    "color",
    "fontSize",
    "font",
    "bold",
    "italic",
    "underline",
    "strike",
    "align",
    "background",
  ] as const) {
    if (change[key] === undefined) continue;
    // Replaced text always keeps a cover; "no fill" there means white.
    if (key === "background" && annotation.kind === "textEdit") {
      next.background = change.background ?? "#ffffff";
    } else {
      (next as Record<string, unknown>)[key] = change[key];
    }
  }
  return next;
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
  rectangle: { color: "#1f6feb", width: 2, fontSize: 14, ...TEXT_DEFAULTS },
  ellipse: { color: "#1f6feb", width: 2, fontSize: 14, ...TEXT_DEFAULTS },
  line: { color: "#111111", width: 2, fontSize: 14, ...TEXT_DEFAULTS },
  arrow: { color: "#111111", width: 2, fontSize: 14, ...TEXT_DEFAULTS },
  note: { color: "#ffd84d", width: 2, fontSize: 14, ...TEXT_DEFAULTS },
};

export const SWATCHES = [
  "#111111",
  "#e5484d",
  "#f76b15",
  "#ffd400",
  "#30a46c",
  "#1f6feb",
  "#8e4ec6",
];
/** Paper colours for sticky notes (soft enough to read dark text on). */
export const NOTE_COLORS = ["#ffd84d", "#ffb871", "#ff9ec2", "#97e3a5", "#93cbff", "#cdb4ff"];
export const STROKE_WIDTHS = [1, 2, 3, 5, 8];
export const FONT_SIZES = [6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72];
/** Fills behind added text. */
export const TEXT_BACKGROUNDS = ["#ffffff", "#fff3a3", "#d7f5dc", "#dbeafe", "#fde2e4", "#f1f5f9"];

export const TOOL_HINTS: Record<EditTool, string> = {
  select: "Click an item to select it, drag to move, double-click text or a note to edit it.",
  editText:
    "Click existing text to replace it. It keeps the original style; change font, size or colour above.",
  text: "Click where the new text should start, then type. Format it with the controls above.",
  highlight: "Select text on the page to highlight it.",
  underline: "Select text on the page to underline it.",
  strikeout: "Select text on the page to strike it out.",
  pen: "Draw freehand with the mouse, pen or trackpad.",
  rectangle: "Drag to draw a rectangle.",
  ellipse: "Drag to draw an ellipse.",
  line: "Drag to draw a line.",
  arrow: "Drag to draw an arrow.",
  note: "Click to place a sticky note and type. Click an existing note to open it.",
};
