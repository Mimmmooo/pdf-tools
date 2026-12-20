import { useLayoutEffect, useRef } from "react";
import type { CSSProperties, KeyboardEvent, Ref } from "react";
import { Check, Trash2 } from "lucide-react";
import type { NoteAnnotation } from "../../lib/annotations";
import { NOTE_COLORS } from "./tools";

/** A rectangle in the page's CSS pixels. */
export interface ViewRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const CARD_WIDTH = 208;
const GAP = 8;
const MARGIN = 4;
const MAX_TEXT_HEIGHT = 168;

/** Place the card beside the note icon, flipping to the left or below when the page edge is near. */
function cardPosition(anchor: ViewRect, page: { width: number; height: number }, height: number) {
  let left = anchor.left + anchor.width + GAP;
  let top = anchor.top - 2;
  if (left + CARD_WIDTH > page.width - MARGIN) {
    left = anchor.left - GAP - CARD_WIDTH;
    if (left < MARGIN) {
      left = Math.min(Math.max(MARGIN, anchor.left), page.width - CARD_WIDTH - MARGIN);
      top = anchor.top + anchor.height + GAP;
    }
  }
  top = Math.max(MARGIN, Math.min(top, page.height - height - MARGIN));
  return { left: Math.max(MARGIN, left), top };
}

/** The sticky-note icon, drawn the same way as in the saved PDF. */
export function NoteIcon({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 20 20" width="100%" height="100%" aria-hidden="true">
      <path
        d="M2.5 1.5h11l4 4v13h-15z"
        fill={color}
        stroke="rgb(15 23 42 / 0.6)"
        strokeWidth="1"
        strokeLinejoin="round"
      />
      <path
        d="M13.5 1.5v4h4"
        fill="rgb(255 255 255 / 0.55)"
        stroke="rgb(15 23 42 / 0.6)"
        strokeWidth="1"
        strokeLinejoin="round"
      />
      <path
        d="M5.5 9h9M5.5 12h9M5.5 15h6"
        stroke="rgb(15 23 42 / 0.55)"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

interface PreviewProps {
  note: NoteAnnotation;
  anchor: ViewRect;
  page: { width: number; height: number };
}

/** Read-only view of a note, shown while it is hovered or selected. */
export function NotePreview({ note, anchor, page }: PreviewProps) {
  const lines = Math.min(6, Math.max(1, note.text.split("\n").length));
  const style: CSSProperties = {
    ...cardPosition(anchor, page, 26 + lines * 18),
    "--note-color": note.color,
  } as CSSProperties;
  return (
    <div className="note-card is-preview" style={style} role="tooltip">
      <p className={note.text ? undefined : "is-empty"}>{note.text || "Empty note"}</p>
    </div>
  );
}

interface EditorProps extends PreviewProps {
  value: string;
  containerRef: Ref<HTMLDivElement>;
  onChange: (value: string) => void;
  onColorChange: (color: string) => void;
  onSave: () => void;
  onCancel: () => void;
  onDelete: () => void;
}

/** Compact card for writing a note: colour, delete and done in a slim bar, text that grows. */
export function NoteEditor({
  note,
  anchor,
  page,
  value,
  containerRef,
  onChange,
  onColorChange,
  onSave,
  onCancel,
  onDelete,
}: EditorProps) {
  const textRef = useRef<HTMLTextAreaElement>(null);

  // Grow with the text up to a limit, then scroll.
  useLayoutEffect(() => {
    const text = textRef.current;
    if (!text) return;
    text.style.height = "auto";
    text.style.height = `${Math.min(text.scrollHeight, MAX_TEXT_HEIGHT)}px`;
  }, [value]);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Ctrl/Cmd+S saves the document, with this note.
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") return;
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
    } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      onSave();
    }
  };

  // Buttons in the bar keep the focus in the text so typing can continue.
  const keepFocus = (event: { preventDefault: () => void }) => event.preventDefault();

  const style: CSSProperties = {
    ...cardPosition(anchor, page, 130),
    "--note-color": note.color,
  } as CSSProperties;

  return (
    <div
      ref={containerRef}
      className="note-card is-editing"
      style={style}
      role="dialog"
      aria-label="Sticky note"
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <div className="note-card-bar">
        <div className="note-card-colors" role="radiogroup" aria-label="Note colour">
          {NOTE_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              role="radio"
              aria-checked={note.color.toLowerCase() === color}
              aria-label={`Colour ${color}`}
              style={{ background: color }}
              onMouseDown={keepFocus}
              onClick={() => onColorChange(color)}
            />
          ))}
        </div>
        <button
          type="button"
          className="note-card-action"
          aria-label="Delete note"
          onMouseDown={keepFocus}
          onClick={onDelete}
        >
          <Trash2 size={14} />
        </button>
        <button
          type="button"
          className="note-card-action"
          aria-label="Done"
          data-shortcut="Mod+Enter"
          onMouseDown={keepFocus}
          onClick={onSave}
        >
          <Check size={14} />
        </button>
      </div>
      <textarea
        ref={textRef}
        autoFocus
        rows={2}
        value={value}
        placeholder="Add a comment…"
        aria-label="Sticky note text"
        onChange={(event) => onChange(event.target.value)}
        onFocus={(event) => {
          const end = event.currentTarget.value.length;
          event.currentTarget.setSelectionRange(end, end);
        }}
        onKeyDown={onKeyDown}
      />
    </div>
  );
}
