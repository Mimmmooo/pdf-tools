import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from "react";
import {
  annotationBounds,
  arrowHead,
  createAnnotationId,
  cssFontFamily,
  fontFamilyFromCss,
  hitTest,
  hitsAnnotation,
  isMeaningful,
  lineBaseline,
  LINE_HEIGHT,
  NOTE_SIZE,
  normalizeBox,
  simplifyStroke,
  textLines,
  translateAnnotation,
} from "../../lib/annotations";
import type {
  Annotation,
  Box,
  FontFamily,
  NoteAnnotation,
  Point,
  TextAnnotation,
  TextEditAnnotation,
} from "../../lib/annotations";
import type { PDFPageProxy } from "../../lib/pdfjs";
import type { PageViewport } from "../viewer/PageView";
import { NoteEditor, NoteIcon, NotePreview } from "./NoteCard";
import { MARKUP_TOOLS } from "./tools";
import type { EditTool, ToolStyle } from "./tools";

interface AnnotationLayerProps {
  page: PDFPageProxy;
  pageNumber: number;
  viewport: PageViewport;
  /** This page's annotations. */
  annotations: Annotation[];
  tool: EditTool;
  style: ToolStyle;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onAdd: (annotation: Annotation) => void;
  onChange: (annotation: Annotation) => void;
  onRemove: (id: string) => void;
  registerViewport: (pageNumber: number, viewport: PageViewport | null) => void;
  /** Show the annotations without editing them (View mode). */
  readOnly?: boolean;
}

/** A line of the page's original text that "Edit text" can replace. */
interface TextRun {
  text: string;
  box: Box;
  x: number;
  baseline: number;
  fontSize: number;
  font: FontFamily;
}

interface Editing {
  annotation: TextAnnotation | TextEditAnnotation | NoteAnnotation;
  isNew: boolean;
  value: string;
}

type Drag = { mode: "move"; start: Point; original: Annotation; moved: boolean } | { mode: "draw" };

let measureContext: CanvasRenderingContext2D | null | undefined;

/** Width of `text` in points, measured with the browser font that matches the PDF font. */
function measureText(text: string, fontSize: number, font: FontFamily): number {
  if (measureContext === undefined) {
    measureContext = document.createElement("canvas").getContext("2d");
  }
  if (!measureContext) return text.length * fontSize * 0.55;
  measureContext.font = `${fontSize}px ${cssFontFamily(font)}`;
  return measureContext.measureText(text).width;
}

function textWidth(text: string, fontSize: number, font: FontFamily): number {
  return Math.max(0, ...textLines(text).map((line) => measureText(line, fontSize, font)));
}

async function loadTextRuns(page: PDFPageProxy): Promise<TextRun[]> {
  const content = await page.getTextContent();
  const runs: TextRun[] = [];
  for (const item of content.items) {
    if (!("str" in item) || !item.str.trim()) continue;
    const [a, b, c, d, e, f] = item.transform as number[];
    // Only upright, unmirrored text can be replaced in place.
    if (Math.abs(b) > 0.01 || Math.abs(c) > 0.01 || a <= 0 || d <= 0) continue;
    const fontSize = d;
    runs.push({
      text: item.str,
      box: [e - 1, f - fontSize * 0.28, e + item.width + 1, f + fontSize * 0.95],
      x: e,
      baseline: f,
      fontSize,
      font: fontFamilyFromCss(content.styles[item.fontName]?.fontFamily),
    });
  }
  return runs;
}

/** The last item matching `test` (topmost when drawn in order). */
function lastWhere<T>(items: readonly T[], test: (item: T) => boolean): T | undefined {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (test(items[index])) return items[index];
  }
  return undefined;
}

const insideBox = ([x, y]: Point, box: Box) =>
  x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3];

/**
 * Edit-mode overlay for one page: draws the page's pending annotations and turns pointer
 * input into new ones for the active tool.
 */
export default function AnnotationLayer({
  page,
  pageNumber,
  viewport,
  annotations,
  tool,
  style,
  selectedId,
  onSelect,
  onAdd,
  onChange,
  onRemove,
  registerViewport,
  readOnly = false,
}: AnnotationLayerProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [draft, setDraft] = useState<Annotation | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [textRuns, setTextRuns] = useState<TextRun[] | null>(null);
  const [hoverRun, setHoverRun] = useState<TextRun | null>(null);
  const [hoverNoteId, setHoverNoteId] = useState<string | null>(null);

  const scale = viewport.scale;
  const rotation = viewport.rotation;

  useEffect(() => {
    registerViewport(pageNumber, viewport);
    return () => registerViewport(pageNumber, null);
  }, [pageNumber, registerViewport, viewport]);

  // The original text is only needed by the "Edit text" tool.
  useEffect(() => {
    if (readOnly || tool !== "editText" || textRuns) return;
    let cancelled = false;
    loadTextRuns(page)
      .then((runs) => {
        if (!cancelled) setTextRuns(runs);
      })
      .catch(() => {
        if (!cancelled) setTextRuns([]);
      });
    return () => {
      cancelled = true;
    };
  }, [page, readOnly, textRuns, tool]);

  useEffect(() => setTextRuns(null), [page]);
  useEffect(() => setHoverRun(null), [tool]);

  const toPdf = (event: { clientX: number; clientY: number }): Point => {
    const rect = layerRef.current!.getBoundingClientRect();
    const [x, y] = viewport.convertToPdfPoint(event.clientX - rect.left, event.clientY - rect.top);
    return [x, y];
  };
  const toView = ([x, y]: Point): Point => {
    const [vx, vy] = viewport.convertToViewportPoint(x, y);
    return [vx, vy];
  };
  const boxToView = ([x1, y1, x2, y2]: Box) => {
    const [ax, ay] = viewport.convertToViewportPoint(x1, y1);
    const [bx, by] = viewport.convertToViewportPoint(x2, y2);
    const [left, top, right, bottom] = normalizeBox(ax, ay, bx, by);
    return { left, top, width: right - left, height: bottom - top };
  };

  const tolerance = 4 / scale;

  const startEditing = (annotation: Editing["annotation"], isNew: boolean) => {
    onSelect(isNew ? null : annotation.id);
    setEditing({ annotation, isNew, value: annotation.text });
  };

  // The latest editing state, so a commit runs once even if several events end the edit.
  const editingRef = useRef<Editing | null>(null);
  editingRef.current = editing;
  /** The open editor (a text field, or the whole note card). */
  const editorRef = useRef<HTMLElement | null>(null);

  const cancelEditing = () => {
    editingRef.current = null;
    setEditing(null);
  };

  const commitEditing = () => {
    const current = editingRef.current;
    if (!current) return;
    editingRef.current = null;
    const { annotation, isNew, value } = current;
    setEditing(null);
    if (annotation.kind === "text") {
      const next: TextAnnotation = {
        ...annotation,
        text: value,
        width: textWidth(value, annotation.fontSize, "sans"),
      };
      if (!isMeaningful(next)) {
        if (!isNew) onRemove(annotation.id);
      } else if (isNew) onAdd(next);
      else if (value !== annotation.text) onChange(next);
    } else if (annotation.kind === "note") {
      const original = annotations.find((item) => item.id === annotation.id);
      if (isNew) onAdd({ ...annotation, text: value });
      else if (
        original?.kind === "note" &&
        (value !== original.text || annotation.color !== original.color)
      ) {
        onChange({ ...annotation, text: value });
      }
    } else {
      const text = value.replace(/\s*\n\s*/g, " ");
      if (isNew && text === annotation.text) return;
      if (isNew) onAdd({ ...annotation, text });
      else if (text !== annotation.text) onChange({ ...annotation, text });
    }
  };

  const commitRef = useRef(commitEditing);
  commitRef.current = commitEditing;

  // A click anywhere outside the open editor saves it. The click only finishes the edit: it
  // does not also start a new note or text box (on this page or another). This does not rely
  // on the editor's blur event, which some webviews do not fire for such clicks.
  const isEditing = editing !== null;
  useEffect(() => {
    if (!isEditing) return;
    const onPointerDownOutside = (event: globalThis.PointerEvent) => {
      const target = event.target as Element | null;
      if (target && editorRef.current?.contains(target)) return;
      commitRef.current();
      if (target?.closest(".annotation-layer")) event.stopPropagation();
    };
    document.addEventListener("pointerdown", onPointerDownOutside, true);
    return () => document.removeEventListener("pointerdown", onPointerDownOutside, true);
  }, [isEditing]);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || editing || readOnly) return;
    const point = toPdf(event);

    if (tool === "select") {
      const hit = hitTest(annotations, pageNumber, point, tolerance);
      onSelect(hit?.id ?? null);
      if (hit) {
        drag.current = { mode: "move", start: point, original: hit, moved: false };
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      return;
    }

    const base = { id: createAnnotationId(), page: pageNumber, color: style.color };
    switch (tool) {
      case "pen":
        drag.current = { mode: "draw" };
        setDraft({ ...base, kind: "ink", width: style.width, strokes: [[...point]] });
        event.currentTarget.setPointerCapture(event.pointerId);
        break;
      case "rectangle":
      case "ellipse":
      case "line":
      case "arrow":
        drag.current = { mode: "draw" };
        setDraft({ ...base, kind: tool, width: style.width, from: point, to: point });
        event.currentTarget.setPointerCapture(event.pointerId);
        break;
      case "text":
        event.preventDefault();
        startEditing(
          {
            ...base,
            kind: "text",
            x: point[0],
            y: point[1] + style.fontSize * 0.6,
            fontSize: style.fontSize,
            text: "",
            width: 0,
          },
          true,
        );
        break;
      case "note": {
        event.preventDefault();
        // Clicking an existing note opens it instead of adding another one on top.
        const existingNote = lastWhere(
          annotations,
          (annotation) =>
            annotation.kind === "note" && hitsAnnotation(annotation, point, tolerance),
        );
        if (existingNote?.kind === "note") {
          startEditing(existingNote, false);
          break;
        }
        startEditing(
          {
            ...base,
            kind: "note",
            x: point[0] - NOTE_SIZE / 2,
            y: point[1] + NOTE_SIZE / 2,
            text: "",
          },
          true,
        );
        break;
      }
      case "editText": {
        event.preventDefault();
        const existing = lastWhere(
          annotations,
          (annotation) => annotation.kind === "textEdit" && insideBox(point, annotation.cover),
        );
        if (existing?.kind === "textEdit") {
          startEditing(existing, false);
          break;
        }
        const run = textRuns && lastWhere(textRuns, (candidate) => insideBox(point, candidate.box));
        if (run) {
          startEditing(
            {
              ...base,
              color: "#000000",
              kind: "textEdit",
              cover: run.box,
              x: run.x,
              baseline: run.baseline,
              fontSize: run.fontSize,
              font: run.font,
              text: run.text,
            },
            true,
          );
        }
        break;
      }
      default:
        break;
    }
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current) {
      if (tool === "editText" && textRuns) {
        const point = toPdf(event);
        const run = lastWhere(textRuns, (candidate) => insideBox(point, candidate.box)) ?? null;
        if (run !== hoverRun) setHoverRun(run);
      }
      return;
    }
    const point = toPdf(event);
    if (current.mode === "move") {
      const dx = point[0] - current.start[0];
      const dy = point[1] - current.start[1];
      if (!current.moved && Math.hypot(dx, dy) * scale < 3) return;
      current.moved = true;
      setDraft(translateAnnotation(current.original, dx, dy));
      return;
    }
    setDraft((previous) => {
      if (!previous) return previous;
      if (previous.kind === "ink") {
        const strokes = previous.strokes.slice();
        strokes[strokes.length - 1] = [...strokes[strokes.length - 1], point[0], point[1]];
        return { ...previous, strokes };
      }
      if (
        previous.kind === "rectangle" ||
        previous.kind === "ellipse" ||
        previous.kind === "line" ||
        previous.kind === "arrow"
      ) {
        return { ...previous, to: point };
      }
      return previous;
    });
  };

  const onPointerUp = () => {
    const current = drag.current;
    drag.current = null;
    if (!current || !draft) {
      setDraft(null);
      return;
    }
    if (current.mode === "move") {
      if (current.moved) onChange(draft);
    } else {
      const finished: Annotation =
        draft.kind === "ink"
          ? { ...draft, strokes: draft.strokes.map((stroke) => simplifyStroke(stroke)) }
          : draft;
      if (isMeaningful(finished)) onAdd(finished);
    }
    setDraft(null);
  };

  const onDoubleClick = (event: { clientX: number; clientY: number }) => {
    if (readOnly || tool !== "select") return;
    const hit = hitTest(annotations, pageNumber, toPdf(event), tolerance);
    if (hit && (hit.kind === "text" || hit.kind === "note" || hit.kind === "textEdit")) {
      startEditing(hit, false);
    }
  };

  // While an item is being moved or edited, draw the moved copy instead of the original.
  const shown = useMemo(() => {
    const hiddenId =
      editing && !editing.isNew && editing.annotation.kind !== "note"
        ? editing.annotation.id
        : draft && drag.current?.mode === "move"
          ? draft.id
          : null;
    const list = annotations.filter((annotation) => annotation.id !== hiddenId);
    if (draft) list.push(draft);
    return list;
  }, [annotations, draft, editing]);

  const selected = shown.find((annotation) => annotation.id === selectedId) ?? null;

  const renderShape = (annotation: Annotation): ReactNode => {
    const key = annotation.id;
    const stroke = annotation.color;
    switch (annotation.kind) {
      case "highlight":
        return (
          <g key={key} className="ann-highlight" fill={stroke}>
            {annotation.rects.map(([x1, y1, x2, y2], index) => (
              <rect key={index} x={x1} y={y1} width={x2 - x1} height={y2 - y1} />
            ))}
          </g>
        );
      case "underline":
      case "strikeout":
        return (
          <g key={key} stroke={stroke}>
            {annotation.rects.map(([x1, y1, x2, y2], index) => {
              const height = y2 - y1;
              const thickness = Math.max(0.6, height * 0.07);
              const y = annotation.kind === "underline" ? y1 + thickness : y1 + height * 0.45;
              return <line key={index} x1={x1} x2={x2} y1={y} y2={y} strokeWidth={thickness} />;
            })}
          </g>
        );
      case "ink":
        return (
          <g
            key={key}
            stroke={stroke}
            strokeWidth={annotation.width}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          >
            {annotation.strokes.map((points, index) =>
              points.length <= 2 ? (
                <circle
                  key={index}
                  cx={points[0]}
                  cy={points[1]}
                  r={annotation.width / 2}
                  fill={stroke}
                  stroke="none"
                />
              ) : (
                <polyline key={index} points={points.join(" ")} />
              ),
            )}
          </g>
        );
      case "rectangle":
      case "ellipse": {
        const [x1, y1, x2, y2] = normalizeBox(
          annotation.from[0],
          annotation.from[1],
          annotation.to[0],
          annotation.to[1],
        );
        const common = { stroke, strokeWidth: annotation.width, fill: "none" };
        return annotation.kind === "rectangle" ? (
          <rect key={key} x={x1} y={y1} width={x2 - x1} height={y2 - y1} {...common} />
        ) : (
          <ellipse
            key={key}
            cx={(x1 + x2) / 2}
            cy={(y1 + y2) / 2}
            rx={(x2 - x1) / 2}
            ry={(y2 - y1) / 2}
            {...common}
          />
        );
      }
      case "line":
      case "arrow": {
        const { from, to } = annotation;
        const head = annotation.kind === "arrow" ? arrowHead(from, to, annotation.width) : null;
        return (
          <g
            key={key}
            stroke={stroke}
            strokeWidth={annotation.width}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          >
            <line x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]} />
            {head && <polyline points={[...head[0], ...to, ...head[1]].join(" ")} />}
          </g>
        );
      }
      case "textEdit": {
        const [x1, y1, x2, y2] = annotation.cover;
        return <rect key={key} x={x1} y={y1} width={x2 - x1} height={y2 - y1} fill="#ffffff" />;
      }
      default:
        return null;
    }
  };

  const renderText = (annotation: Annotation): ReactNode => {
    if (annotation.kind !== "text" && annotation.kind !== "textEdit") return null;
    const font = annotation.kind === "text" ? "sans" : annotation.font;
    const lines = annotation.kind === "text" ? textLines(annotation.text) : [annotation.text];
    return (
      <g
        key={annotation.id}
        fill={annotation.color}
        fontFamily={cssFontFamily(font)}
        fontSize={annotation.fontSize * scale}
      >
        {lines.map((line, index) => {
          const baseline =
            annotation.kind === "text"
              ? lineBaseline(annotation.y, annotation.fontSize, index)
              : annotation.baseline;
          const [x, y] = toView([annotation.x, baseline]);
          return (
            <text
              key={index}
              x={x}
              y={y}
              xmlSpace="preserve"
              transform={rotation ? `rotate(${rotation} ${x} ${y})` : undefined}
            >
              {line}
            </text>
          );
        })}
      </g>
    );
  };

  const outline = (box: Box, className: string) => {
    const rect = boxToView(box);
    return (
      <rect
        className={className}
        x={rect.left}
        y={rect.top}
        width={rect.width}
        height={rect.height}
      />
    );
  };

  const editorStyle = (): CSSProperties | undefined => {
    if (!editing) return undefined;
    const { annotation, value } = editing;
    if (annotation.kind === "note") return undefined;
    const font = annotation.kind === "text" ? "sans" : annotation.font;
    const widthInPoints = textWidth(value || " ", annotation.fontSize, font);
    const box =
      annotation.kind === "text"
        ? boxToView(annotationBounds({ ...annotation, text: value || " ", width: widthInPoints }))
        : boxToView(annotation.cover);
    return {
      left: box.left,
      top: box.top,
      width: Math.max(box.width, (widthInPoints + annotation.fontSize) * scale) + 8,
      minHeight: box.height,
      fontSize: annotation.fontSize * scale,
      fontFamily: cssFontFamily(font),
      lineHeight: LINE_HEIGHT,
      color: annotation.color,
    };
  };

  const onEditorKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      cancelEditing();
    } else if (
      event.key === "Enter" &&
      (event.metaKey ||
        event.ctrlKey ||
        (!event.shiftKey && editing?.annotation.kind === "textEdit"))
    ) {
      event.preventDefault();
      commitEditing();
    }
  };

  const passThrough = readOnly || MARKUP_TOOLS.has(tool);
  const notes = shown.filter(
    (annotation): annotation is NoteAnnotation => annotation.kind === "note",
  );
  if (editing?.isNew && editing.annotation.kind === "note") notes.push(editing.annotation);

  return (
    <div
      ref={layerRef}
      className={`annotation-layer${readOnly ? "" : ` tool-${tool}`}${passThrough ? " is-passthrough" : ""}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={onDoubleClick}
    >
      <svg className="annotation-svg" width={viewport.width} height={viewport.height}>
        <g transform={`matrix(${viewport.transform.join(" ")})`}>{shown.map(renderShape)}</g>
        {shown.map(renderText)}
        {hoverRun && !editing && outline(hoverRun.box, "ann-hover")}
        {selected && !editing && outline(annotationBounds(selected), "ann-selection")}
      </svg>

      {notes.map((note) => {
        const box = boxToView(annotationBounds(note));
        return (
          <div
            key={note.id}
            className={`ann-note${note.id === selectedId ? " is-selected" : ""}`}
            aria-label={note.text ? `Sticky note: ${note.text}` : "Sticky note"}
            style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
            onPointerEnter={() => setHoverNoteId(note.id)}
            onPointerLeave={() => setHoverNoteId((id) => (id === note.id ? null : id))}
          >
            <NoteIcon
              color={editing?.annotation.id === note.id ? editing.annotation.color : note.color}
            />
          </div>
        );
      })}

      {!editing &&
        notes
          .filter((note) => note.id === hoverNoteId || note.id === selectedId)
          .map((note) => (
            <NotePreview
              key={note.id}
              note={note}
              anchor={boxToView(annotationBounds(note))}
              page={viewport}
            />
          ))}

      {editing?.annotation.kind === "note" && (
        <NoteEditor
          note={editing.annotation}
          anchor={boxToView(annotationBounds(editing.annotation))}
          page={viewport}
          value={editing.value}
          containerRef={(element) => {
            editorRef.current = element;
          }}
          onChange={(value) => setEditing((previous) => previous && { ...previous, value })}
          onColorChange={(color) =>
            setEditing(
              (previous) =>
                previous && { ...previous, annotation: { ...previous.annotation, color } },
            )
          }
          onSave={commitEditing}
          onCancel={cancelEditing}
          onDelete={() => {
            const { annotation, isNew } = editing;
            cancelEditing();
            if (!isNew) onRemove(annotation.id);
          }}
        />
      )}

      {editing && editing.annotation.kind !== "note" && (
        <textarea
          ref={(element) => {
            editorRef.current = element;
          }}
          className={`ann-editor is-${editing.annotation.kind}`}
          style={editorStyle()}
          autoFocus
          value={editing.value}
          rows={Math.max(1, textLines(editing.value).length)}
          placeholder="Type here"
          aria-label={editing.annotation.kind === "text" ? "New text" : "Replacement text"}
          onPointerDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onChange={(event) =>
            setEditing((previous) => previous && { ...previous, value: event.target.value })
          }
          onFocus={(event) => {
            // Reopened text continues where it ends.
            const end = event.currentTarget.value.length;
            event.currentTarget.setSelectionRange(end, end);
          }}
          onKeyDown={onEditorKeyDown}
          onBlur={commitEditing}
        />
      )}
    </div>
  );
}
