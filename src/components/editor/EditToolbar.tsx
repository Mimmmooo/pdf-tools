import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import type { LucideIcon } from "lucide-react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  CaseSensitive,
  ChevronDown,
  ChevronUp,
  Crop,
  Eraser,
  FlipHorizontal2,
  FlipVertical2,
  Highlighter,
  Italic,
  Minus,
  MousePointer2,
  PaintBucket,
  PenLine,
  Plus,
  RotateCcw,
  RotateCw,
  ScanText,
  SlidersHorizontal,
  Strikethrough,
  TextCursorInput,
  Underline,
  UnfoldVertical,
  X,
} from "lucide-react";
import {
  ERASER_SIZES,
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
import ColorInput from "../ColorInput";
import FontPicker from "./FontPicker";
import InsertMenu from "./InsertMenu";
import RibbonMenu from "./RibbonMenu";
import SizeSlider from "./SizeSlider";
import SymbolPicker from "./SymbolPicker";
import { PICTURE_LOOKS } from "./pictureTools";
import type { PictureAction, SelectedPicture } from "./pictureTools";

/**
 * Tools for what is on the page already, in groups: choosing, marking text, drawing. New things
 * come from the Insert menu.
 */
const TOOLS: Array<Array<{ tool: EditTool; label: string; icon: LucideIcon }>> = [
  [
    { tool: "select", label: "Select and move", icon: MousePointer2 },
    { tool: "editText", label: "Edit existing text", icon: TextCursorInput },
  ],
  [
    { tool: "highlight", label: "Highlight", icon: Highlighter },
    { tool: "underline", label: "Underline", icon: Underline },
    { tool: "strikeout", label: "Strikethrough", icon: Strikethrough },
  ],
  [{ tool: "pen", label: "Pen", icon: PenLine }],
];

interface EditToolbarProps {
  tool: EditTool;
  style: ToolStyle;
  /** Show font, size, style, colour and fill controls (text tools or a selected text item). */
  showTextFormat?: boolean;
  /** Alignment applies to added text boxes, not to replaced lines. */
  canAlign?: boolean;
  /** A selected drawing whose colour (and line width) can be changed. */
  selectedShape?: "color" | "stroke" | null;
  onToolChange: (tool: EditTool) => void;
  onStyleChange: (style: Partial<ToolStyle>) => void;
  /** The line width while its slider is moved, to show it on the selected drawing; null at the end. */
  onWidthPreview?: (width: number | null) => void;
  /** Change the letter case of the selected text or the text being typed. */
  onTextCase?: (textCase: TextCase) => void;
  /** Put a sign into the text being typed or selected; undefined while there is none. */
  onInsertSymbol?: (symbol: string) => void;
  onInsertPicture: () => void;
  onInsertEquation: () => void;
  /** The selected picture, which the ribbon can crop, turn, flip and give a new look. */
  picture?: SelectedPicture | null;
  onPicture?: (action: PictureAction) => void;
  /** Hides the ribbon and the toolbar above it. */
  onHide: () => void;
}

const Divider = () => <span className="format-divider" aria-hidden="true" />;

/** Colours to choose from, any other colour, and the dropper. */
function Swatches({
  colors,
  value,
  name,
  customLabel,
  onChange,
}: {
  colors: string[];
  value: string | null;
  /** What each one is called: "Colour", "Fill". */
  name: string;
  customLabel: string;
  onChange: (color: string) => void;
}) {
  return (
    <>
      {colors.map((color) => (
        <button
          key={color}
          className="color-swatch"
          role="radio"
          aria-checked={value?.toLowerCase() === color}
          aria-label={`${name} ${color}`}
          style={{ background: color }}
          onClick={() => onChange(color)}
        />
      ))}
      <ColorInput value={value ?? "#ffffff"} label={customLabel} onChange={onChange} />
    </>
  );
}

/** Font, size, style, alignment, spacing and colours of text. */
function TextFormatControls({
  style,
  canAlign,
  onStyleChange,
  onTextCase,
  onInsertSymbol,
}: {
  style: ToolStyle;
  canAlign: boolean;
  onInsertSymbol?: (symbol: string) => void;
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
              {value}
            </option>
          ))}
        </select>
        <button className="tool-button" aria-label="Larger text" onClick={() => step(1)}>
          +
        </button>
      </div>

      <Divider />
      {toggles.map(({ key, label, shortcut, icon: Icon }) => (
        <button
          key={key}
          className="tool-button"
          aria-label={label}
          data-shortcut={shortcut ? `Mod+${shortcut}` : undefined}
          aria-pressed={style[key]}
          onClick={() => onStyleChange({ [key]: !style[key] })}
        >
          <Icon size={16} />
        </button>
      ))}

      <Divider />
      <RibbonMenu
        label="Text colour"
        className="color-button"
        panelClass="color-panel"
        icon={
          <>
            <Baseline size={16} />
            <span style={{ background: style.color }} />
          </>
        }
      >
        <h3>Text colour</h3>
        <div className="color-group" role="radiogroup" aria-label="Text colour">
          <Swatches
            colors={SWATCHES}
            value={style.color}
            name="Text colour"
            customLabel="Custom text colour"
            onChange={(color) => onStyleChange({ color })}
          />
        </div>
      </RibbonMenu>
      <RibbonMenu
        label="Background"
        className="color-button"
        panelClass="color-panel"
        icon={
          <>
            <PaintBucket size={16} />
            <span
              className={style.background ? undefined : "is-none"}
              style={{ background: style.background ?? undefined }}
            />
          </>
        }
      >
        <h3>Background</h3>
        <div className="color-group" role="radiogroup" aria-label="Background">
          <button
            className="color-swatch is-none"
            role="radio"
            aria-checked={!style.background}
            aria-label="No fill"
            onClick={() => onStyleChange({ background: null })}
          />
          <Swatches
            colors={TEXT_BACKGROUNDS}
            value={style.background}
            name="Fill"
            customLabel="Custom fill colour"
            onChange={(background) => onStyleChange({ background })}
          />
        </div>
      </RibbonMenu>

      <Divider />
      {canAlign &&
        aligns.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            className="tool-button"
            aria-label={label}
            aria-pressed={style.align === value}
            onClick={() => onStyleChange({ align: value })}
          >
            <Icon size={16} />
          </button>
        ))}
      <RibbonMenu label="Spacing" panelClass="spacing-panel" icon={<UnfoldVertical size={16} />}>
        {canAlign && (
          <label>
            Between lines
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
        <label>
          Between letters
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
      </RibbonMenu>
      {onTextCase && (
        <RibbonMenu label="Change case" panelClass="case-panel" icon={<CaseSensitive size={18} />}>
          {(close) =>
            TEXT_CASES.map((choice) => (
              <button
                key={choice.value}
                onClick={() => {
                  onTextCase(choice.value);
                  close();
                }}
              >
                {choice.label}
              </button>
            ))
          }
        </RibbonMenu>
      )}
      <SymbolPicker
        ready={Boolean(onInsertSymbol)}
        onInsert={(symbol) => onInsertSymbol?.(symbol)}
      />
    </div>
  );
}

/** What can be done with a selected picture. */
function PictureControls({
  picture,
  onPicture,
}: {
  picture: SelectedPicture;
  onPicture: (action: PictureAction) => void;
}) {
  const { cropping, busy } = picture;
  // While its crop frame is shown, the frame is kept or left first.
  const held = cropping || busy;
  const button = (action: PictureAction, label: string, Icon: LucideIcon, shortcut?: string) => (
    <button
      className="tool-button"
      aria-label={label}
      data-shortcut={shortcut}
      disabled={held}
      onClick={() => onPicture(action)}
    >
      <Icon size={17} />
    </button>
  );
  return (
    <div className="toolbar-group picture-tools" role="group" aria-label="Picture">
      <button
        className="tool-button"
        aria-label={cropping ? "Cut the picture to the frame" : "Crop the picture"}
        aria-pressed={cropping}
        data-shortcut={cropping ? "Enter" : undefined}
        disabled={busy}
        onClick={() => onPicture("crop")}
      >
        <Crop size={17} />
      </button>
      {cropping && (
        <button
          className="tool-button"
          aria-label="Leave the picture whole"
          data-shortcut="Esc"
          onClick={() => onPicture("cancelCrop")}
        >
          <X size={17} />
        </button>
      )}
      {button("turnLeft", "Turn the picture left", RotateCcw)}
      {button("turnRight", "Turn the picture right", RotateCw)}
      {button("flipAcross", "Flip the picture left to right", FlipHorizontal2)}
      {button("flipUpDown", "Flip the picture upside down", FlipVertical2)}
      <DropdownMenu.Root>
        <DropdownMenu.Trigger
          className="tool-button picture-look"
          aria-label="Picture look"
          disabled={held}
        >
          <SlidersHorizontal size={16} />
          <ChevronDown size={12} />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className="menu"
            align="start"
            sideOffset={6}
            collisionPadding={12}
            onCloseAutoFocus={(event) => event.preventDefault()}
          >
            {PICTURE_LOOKS.map(({ look, label }) => (
              <DropdownMenu.Item key={look} className="menu-item" onSelect={() => onPicture(look)}>
                {label}
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <Divider />
      {button("smaller", "Make the picture smaller", Minus, "-")}
      {button("larger", "Make the picture larger", Plus, "+")}
      {picture.canRead && button("read", "Read the text in this picture", ScanText)}
    </div>
  );
}

export default function EditToolbar({
  tool,
  style,
  showTextFormat = false,
  canAlign = false,
  selectedShape = null,
  onToolChange,
  onStyleChange,
  onWidthPreview,
  onTextCase,
  onInsertSymbol,
  onInsertPicture,
  onInsertEquation,
  picture = null,
  onPicture,
  onHide,
}: EditToolbarProps) {
  const showColor =
    Boolean(selectedShape) ||
    (tool !== "select" && tool !== "editText" && tool !== "eraser" && !showTextFormat);

  return (
    <div className="edit-toolbar" role="toolbar" aria-label="Edit tools">
      <InsertMenu
        tool={tool}
        onPicture={onInsertPicture}
        onEquation={onInsertEquation}
        onTool={onToolChange}
      />
      <div className="toolbar-group edit-tools">
        {TOOLS.map((group) => (
          <div className="tool-set" key={group[0].tool}>
            {group.map(({ tool: value, label, icon: Icon }) => (
              <button
                key={value}
                className="tool-button"
                aria-label={label}
                aria-pressed={tool === value}
                onClick={() => onToolChange(value)}
              >
                <Icon size={17} />
              </button>
            ))}
            {/* For what was drawn or added, so it comes with the pen. */}
            {group[0].tool === "pen" && (
              <button
                className="tool-button"
                aria-label="Eraser"
                aria-pressed={tool === "eraser"}
                onClick={() => onToolChange("eraser")}
              >
                <Eraser size={17} />
              </button>
            )}
          </div>
        ))}
      </div>

      {(showColor || showTextFormat || tool === "eraser" || selectedShape === "stroke") && (
        <Divider />
      )}

      {tool === "eraser" && (
        <div className="segmented eraser-mode" role="radiogroup" aria-label="What to erase">
          {(["part", "line"] as const).map((mode) => (
            <button
              key={mode}
              role="radio"
              aria-checked={style.eraser === mode}
              onClick={() => onStyleChange({ eraser: mode })}
            >
              {mode === "part" ? "Part" : "Whole item"}
            </button>
          ))}
        </div>
      )}

      {tool === "eraser" && style.eraser === "part" && (
        <SizeSlider
          key="eraser"
          label="Eraser size"
          sizes={ERASER_SIZES}
          value={style.width}
          onChange={(width) => onStyleChange({ width })}
        />
      )}

      {showColor && (
        <div className="toolbar-group" role="radiogroup" aria-label="Colour">
          <Swatches
            colors={tool === "note" ? NOTE_COLORS : SWATCHES}
            value={style.color}
            name="Colour"
            customLabel="Custom colour"
            onChange={(color) => onStyleChange({ color })}
          />
        </div>
      )}

      {(STROKE_TOOLS.has(tool) || selectedShape === "stroke") && (
        <>
          <Divider />
          <SizeSlider
            key="line"
            label="Line width"
            sizes={STROKE_WIDTHS}
            value={style.width}
            color={style.color}
            onChange={(width) => onStyleChange({ width })}
            onPreview={onWidthPreview}
          />
        </>
      )}

      {picture && onPicture && (
        <>
          <Divider />
          <PictureControls picture={picture} onPicture={onPicture} />
        </>
      )}

      {showTextFormat && (
        <TextFormatControls
          style={style}
          canAlign={canAlign}
          onStyleChange={onStyleChange}
          onTextCase={onTextCase}
          onInsertSymbol={onInsertSymbol}
        />
      )}

      <p className="edit-hint" title={TOOL_HINTS[tool]}>
        {TOOL_HINTS[tool]}
      </p>
      <button
        className="tool-button ribbon-toggle"
        aria-label="Hide the toolbar and ribbon"
        onClick={onHide}
      >
        <ChevronUp size={15} />
      </button>
    </div>
  );
}
