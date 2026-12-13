import type { LucideIcon } from "lucide-react";
import {
  Circle,
  Highlighter,
  Minus,
  MousePointer2,
  MoveUpRight,
  PenLine,
  Square,
  StickyNote,
  Strikethrough,
  TextCursorInput,
  Trash2,
  Type,
  Underline,
} from "lucide-react";
import {
  FONT_SIZES,
  NOTE_COLORS,
  STROKE_TOOLS,
  STROKE_WIDTHS,
  SWATCHES,
  TOOL_HINTS,
} from "./tools";
import type { EditTool, ToolStyle } from "./tools";

const TOOLS: Array<{ tool: EditTool; label: string; icon: LucideIcon }> = [
  { tool: "select", label: "Select and move", icon: MousePointer2 },
  { tool: "editText", label: "Edit existing text", icon: TextCursorInput },
  { tool: "text", label: "Add text", icon: Type },
  { tool: "highlight", label: "Highlight", icon: Highlighter },
  { tool: "underline", label: "Underline", icon: Underline },
  { tool: "strikeout", label: "Strikethrough", icon: Strikethrough },
  { tool: "pen", label: "Pen", icon: PenLine },
  { tool: "rectangle", label: "Rectangle", icon: Square },
  { tool: "ellipse", label: "Ellipse", icon: Circle },
  { tool: "line", label: "Line", icon: Minus },
  { tool: "arrow", label: "Arrow", icon: MoveUpRight },
  { tool: "note", label: "Sticky note", icon: StickyNote },
];

interface EditToolbarProps {
  tool: EditTool;
  style: ToolStyle;
  hasSelection: boolean;
  onToolChange: (tool: EditTool) => void;
  onStyleChange: (style: Partial<ToolStyle>) => void;
  onDeleteSelection: () => void;
}

export default function EditToolbar({
  tool,
  style,
  hasSelection,
  onToolChange,
  onStyleChange,
  onDeleteSelection,
}: EditToolbarProps) {
  const showColor = tool !== "select" && tool !== "editText";
  return (
    <div className="edit-toolbar" role="toolbar" aria-label="Edit tools">
      <div className="toolbar-group edit-tools">
        {TOOLS.map(({ tool: value, label, icon: Icon }) => (
          <button
            key={value}
            className="tool-button"
            aria-label={label}
            title={label}
            aria-pressed={tool === value}
            onClick={() => onToolChange(value)}
          >
            <Icon size={17} />
          </button>
        ))}
      </div>

      {showColor && (
        <div className="toolbar-group" role="radiogroup" aria-label="Colour">
          {(tool === "note" ? NOTE_COLORS : SWATCHES).map((color) => (
            <button
              key={color}
              className="color-swatch"
              role="radio"
              aria-checked={style.color.toLowerCase() === color}
              aria-label={`Colour ${color}`}
              style={{ background: color }}
              onClick={() => onStyleChange({ color })}
            />
          ))}
          <input
            className="color-input"
            type="color"
            aria-label="Custom colour"
            value={style.color}
            onChange={(event) => onStyleChange({ color: event.target.value })}
          />
        </div>
      )}

      {STROKE_TOOLS.has(tool) && (
        <label className="edit-select">
          Width
          <select
            value={style.width}
            onChange={(event) => onStyleChange({ width: Number(event.target.value) })}
          >
            {STROKE_WIDTHS.map((width) => (
              <option key={width} value={width}>
                {width} pt
              </option>
            ))}
          </select>
        </label>
      )}

      {tool === "text" && (
        <label className="edit-select">
          Size
          <select
            value={style.fontSize}
            onChange={(event) => onStyleChange({ fontSize: Number(event.target.value) })}
          >
            {FONT_SIZES.map((size) => (
              <option key={size} value={size}>
                {size} pt
              </option>
            ))}
          </select>
        </label>
      )}

      {hasSelection && (
        <button
          className="tool-button"
          aria-label="Delete selected item"
          title="Delete (Del)"
          onClick={onDeleteSelection}
        >
          <Trash2 size={17} />
        </button>
      )}

      <p className="edit-hint">{TOOL_HINTS[tool]}</p>
    </div>
  );
}
