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
  /** Font size in points (added text). */
  fontSize: number;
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
  select: { color: "#111111", width: 2, fontSize: 14 },
  editText: { color: "#000000", width: 2, fontSize: 12 },
  text: { color: "#111111", width: 2, fontSize: 14 },
  highlight: { color: "#ffd400", width: 2, fontSize: 14 },
  underline: { color: "#1f6feb", width: 2, fontSize: 14 },
  strikeout: { color: "#e5484d", width: 2, fontSize: 14 },
  pen: { color: "#e5484d", width: 2, fontSize: 14 },
  rectangle: { color: "#1f6feb", width: 2, fontSize: 14 },
  ellipse: { color: "#1f6feb", width: 2, fontSize: 14 },
  line: { color: "#111111", width: 2, fontSize: 14 },
  arrow: { color: "#111111", width: 2, fontSize: 14 },
  note: { color: "#ffd84d", width: 2, fontSize: 14 },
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
export const FONT_SIZES = [8, 10, 12, 14, 16, 18, 24, 32];

export const TOOL_HINTS: Record<EditTool, string> = {
  select: "Click an item to select it, drag to move, double-click text or a note to edit it.",
  editText:
    "Click existing text to replace it. The old text is covered, not removed from the file.",
  text: "Click where the new text should start, then type.",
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
