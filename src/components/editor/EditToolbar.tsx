import type { LucideIcon } from "lucide-react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronDown,
  ChevronUp,
  Circle,
  Italic,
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
  LETTER_SPACINGS,
  LINE_SPACINGS,
  NOTE_COLORS,
  STROKE_TOOLS,
  STROKE_WIDTHS,
  SWATCHES,
  TEXT_BACKGROUNDS,
  TEXT_CASES,
  TOOL_HINTS,
} from "./tools";
import type { EditTool, TextCase, ToolStyle } from "./tools";
import { detectFont } from "../../lib/annotations";
import { useSystemFontFamilies } from "../../lib/systemFonts";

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
  /** Show font, size, style, colour and fill controls (text tools or a selected text item). */
  showTextFormat?: boolean;
  /** Alignment applies to added text boxes, not to replaced lines. */
  canAlign?: boolean;
  hasSelection: boolean;
  onToolChange: (tool: EditTool) => void;
  onStyleChange: (style: Partial<ToolStyle>) => void;
  /** Change the letter case of the selected text or the text being typed. */
  onTextCase?: (textCase: TextCase) => void;
  onDeleteSelection: () => void;
  /** The ribbon is folded down to one slim row. */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}

const FONT_CHOICES: Array<{ value: ToolStyle["font"]; label: string }> = [
  { value: "sans", label: "Sans serif (Helvetica)" },
  { value: "serif", label: "Serif (Times)" },
  { value: "mono", label: "Monospace (Courier)" },
];

/** Every standard and installed font, in one menu. */
function FontPicker({
  style,
  onStyleChange,
}: {
  style: ToolStyle;
  onStyleChange: (style: Partial<ToolStyle>) => void;
}) {
  const families = useSystemFontFamilies();
  const current = style.fontFace;
  const installed =
    current && !families.some((family) => family === current) ? [current, ...families] : families;
  return (
    <label className="edit-select font-picker">
      <span className="sr-only">Font</span>
      <select
        aria-label="Font"
        title={current ?? FONT_CHOICES.find((choice) => choice.value === style.font)?.label}
        style={{ fontFamily: current ? `"${current}"` : undefined }}
        value={current ? `face:${current}` : `std:${style.font}`}
        onChange={(event) => {
          const value = event.target.value;
          if (value.startsWith("std:")) {
            onStyleChange({ font: value.slice(4) as ToolStyle["font"], fontFace: null });
          } else {
            const family = value.slice(5);
            // The standard family stands in if the font is missing on another computer.
            onStyleChange({ fontFace: family, font: detectFont(family, undefined).family });
          }
        }}
      >
        <optgroup label="Standard PDF fonts">
          {FONT_CHOICES.map((choice) => (
            <option key={choice.value} value={`std:${choice.value}`}>
              {choice.label}
            </option>
          ))}
        </optgroup>
        {installed.length > 0 && (
          <optgroup label={`Installed fonts (${installed.length})`}>
            {installed.map((family) => (
              <option key={family} value={`face:${family}`}>
                {family}
              </option>
            ))}
          </optgroup>
        )}
      </select>
    </label>
  );
}

/** Font, size, bold/italic/underline/strikethrough, alignment, colour and fill for text. */
function TextFormatControls({
  style,
  canAlign,
  onStyleChange,
  onTextCase,
}: {
  style: ToolStyle;
  canAlign: boolean;
  onStyleChange: (style: Partial<ToolStyle>) => void;
  onTextCase?: (textCase: TextCase) => void;
}) {
  const size = Math.round(style.fontSize * 10) / 10;
  const sizes = FONT_SIZES.includes(size)
    ? FONT_SIZES
    : [...FONT_SIZES, size].sort((a, b) => a - b);
  const toggles: Array<{
    key: "bold" | "italic" | "underline" | "strike";
    label: string;
    shortcut: string;
    icon: LucideIcon;
  }> = [
    { key: "bold", label: "Bold text", shortcut: "B", icon: Bold },
    { key: "italic", label: "Italic text", shortcut: "I", icon: Italic },
    { key: "underline", label: "Underline text", shortcut: "U", icon: Underline },
    { key: "strike", label: "Strike through text", shortcut: "", icon: Strikethrough },
  ];
  const aligns: Array<{ value: ToolStyle["align"]; label: string; icon: LucideIcon }> = [
    { value: "left", label: "Align left", icon: AlignLeft },
    { value: "center", label: "Align centre", icon: AlignCenter },
    { value: "right", label: "Align right", icon: AlignRight },
  ];
  const step = (delta: number) =>
    onStyleChange({ fontSize: Math.max(4, Math.min(200, Math.round((size + delta) * 2) / 2)) });

  return (
    <div
      className="toolbar-group text-format"
      role="group"
      aria-label="Text formatting"
      // Keep the cursor in the text being typed while buttons are pressed.
      onMouseDown={(event) => {
        if (!(event.target as Element).closest("select, input")) event.preventDefault();
      }}
    >
      <FontPicker style={style} onStyleChange={onStyleChange} />

      <div className="size-stepper">
        <button className="tool-button" aria-label="Smaller text" onClick={() => step(-1)}>
          −
        </button>
        <select
          aria-label="Font size"
          value={size}
          onChange={(event) => onStyleChange({ fontSize: Number(event.target.value) })}
        >
          {sizes.map((value) => (
            <option key={value} value={value}>
              {value} pt
            </option>
          ))}
        </select>
        <button className="tool-button" aria-label="Larger text" onClick={() => step(1)}>
          +
        </button>
      </div>

      {toggles.map(({ key, label, shortcut, icon: Icon }) => (
        <button
          key={key}
          className="tool-button"
          aria-label={label}
          title={shortcut ? `${label} (Ctrl/Cmd+${shortcut})` : label}
          aria-pressed={style[key]}
          onClick={() => onStyleChange({ [key]: !style[key] })}
        >
          <Icon size={16} />
        </button>
      ))}

      {canAlign &&
        aligns.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            className="tool-button"
            aria-label={label}
            title={label}
            aria-pressed={style.align === value}
            onClick={() => onStyleChange({ align: value })}
          >
            <Icon size={16} />
          </button>
        ))}

      {canAlign && (
        <label className="edit-select" title="Line spacing">
          <span className="format-label">Lines</span>
          <select
            aria-label="Line spacing"
            value={style.lineHeight}
            onChange={(event) => onStyleChange({ lineHeight: Number(event.target.value) })}
          >
            {LINE_SPACINGS.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
        </label>
      )}

      <label className="edit-select" title="Letter spacing">
        <span className="format-label">Spacing</span>
        <select
          aria-label="Letter spacing"
          value={style.letterSpacing}
          onChange={(event) => onStyleChange({ letterSpacing: Number(event.target.value) })}
        >
          {LETTER_SPACINGS.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </select>
      </label>

      {onTextCase && (
        <label className="edit-select" title="Change case">
          <span className="sr-only">Change case</span>
          <select
            aria-label="Change case"
            value=""
            onChange={(event) => {
              if (event.target.value) onTextCase(event.target.value as TextCase);
            }}
          >
            <option value="">Aa Case</option>
            {TEXT_CASES.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
        </label>
      )}

      <span className="format-divider" />
      <div className="color-group" role="radiogroup" aria-label="Text colour">
        {SWATCHES.map((color) => (
          <button
            key={color}
            className="color-swatch"
            role="radio"
            aria-checked={style.color.toLowerCase() === color}
            aria-label={`Text colour ${color}`}
            style={{ background: color }}
            onClick={() => onStyleChange({ color })}
          />
        ))}
        <input
          className="color-input"
          type="color"
          aria-label="Custom text colour"
          title="Text colour"
          value={style.color}
          onChange={(event) => onStyleChange({ color: event.target.value })}
        />
      </div>

      <span className="format-divider" />
      <div className="color-group" role="radiogroup" aria-label="Background">
        <span className="format-label">Fill</span>
        <button
          className="color-swatch is-none"
          role="radio"
          aria-checked={!style.background}
          aria-label="No fill"
          title="No fill"
          onClick={() => onStyleChange({ background: null })}
        />
        {TEXT_BACKGROUNDS.map((color) => (
          <button
            key={color}
            className="color-swatch"
            role="radio"
            aria-checked={style.background?.toLowerCase() === color}
            aria-label={`Fill ${color}`}
            style={{ background: color }}
            onClick={() => onStyleChange({ background: color })}
          />
        ))}
        <input
          className="color-input"
          type="color"
          aria-label="Custom fill colour"
          title="Fill colour"
          value={style.background ?? "#ffffff"}
          onChange={(event) => onStyleChange({ background: event.target.value })}
        />
      </div>
    </div>
  );
}

export default function EditToolbar({
  tool,
  style,
  showTextFormat = false,
  canAlign = false,
  hasSelection,
  onToolChange,
  onStyleChange,
  onTextCase,
  onDeleteSelection,
  collapsed = false,
  onToggleCollapsed,
}: EditToolbarProps) {
  const showColor = tool !== "select" && tool !== "editText" && !showTextFormat;
  const toggle = onToggleCollapsed && (
    <button
      className="tool-button ribbon-toggle"
      aria-label={collapsed ? "Show the ribbon" : "Minimize the ribbon"}
      aria-expanded={!collapsed}
      title={collapsed ? "Show the ribbon" : "Minimize the ribbon"}
      onClick={onToggleCollapsed}
    >
      {collapsed ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
    </button>
  );

  if (collapsed) {
    const current = TOOLS.find((item) => item.tool === tool);
    const Icon = current?.icon;
    return (
      <div className="edit-toolbar is-collapsed" role="toolbar" aria-label="Edit tools">
        <span className="ribbon-current">
          {Icon && <Icon size={15} aria-hidden="true" />}
          {current?.label}
        </span>
        {toggle}
      </div>
    );
  }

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

      {showTextFormat && (
        <TextFormatControls
          style={style}
          canAlign={canAlign}
          onStyleChange={onStyleChange}
          onTextCase={onTextCase}
        />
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
      {toggle}
    </div>
  );
}
