import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from "react";
import { loadTextRuns, untilVisible } from "./textRuns";
import type { TextRun } from "./textRuns";
import {
  annotationBounds,
  arrowHead,
  createAnnotationId,
  cssTextStyle,
  fitScale,
  hitTest,
  hitsAnnotation,
  isMeaningful,
  lineBaseline,
  NOTE_SIZE,
  normalizeBox,
  resizeAnnotation,
  resizeHandles,
  simplifyStroke,
  textFormat,
  textLines,
  translateAnnotation,
  uprightMatrix,
} from "../../lib/annotations";
import type {
  Annotation,
  Box,
  NoteAnnotation,
  Point,
  ResizeHandle,
  TextAnnotation,
  TextEditAnnotation,
} from "../../lib/annotations";
import { X } from "lucide-react";
import { measureText, textWidth, withTextWidth } from "../../lib/measureText";
import { inkReach, isPlainBackground, paintOutText, sampleTextColors } from "../../lib/pageColors";
import type { SampledColors } from "../../lib/pageColors";
import { cachedSystemFonts, ensureWebFontsFor, matchInstalledFamily } from "../../lib/systemFonts";
import { logError } from "../../lib/log";
import type { PDFPageProxy } from "../../lib/pdfjs";
import type { ActualTextSource } from "../../lib/convert/actualText";
import { BENGALI } from "../../lib/scripts";
import type { PageViewport } from "../viewer/PageView";
import { NoteEditor, NoteIcon, NotePreview } from "./NoteCard";
import { applyTextCase, MARKUP_TOOLS, styleFromText, textChanges } from "./tools";
import type { EditTool, TextCase, ToolStyle } from "./tools";

/** A formatting change made in the toolbar; `seq` tells repeated identical changes apart. */
export interface StyleChange {
  seq: number;
  change: Partial<ToolStyle>;
  /** Change the letter case of the text being typed. */
  textCase?: TextCase;
  /** Put this in the text being typed, at the cursor. */
  insert?: string;
}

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
  /** An item was double-clicked that is changed in a dialog (a formula). */
  onOpen?: (annotation: Annotation) => void;
  registerViewport: (pageNumber: number, viewport: PageViewport | null) => void;
  /** The latest toolbar formatting change, applied to text being typed. */
  styleChange?: StyleChange | null;
  /** Reports the formatting of the text being typed (null when nothing is), for the toolbar. */
  onEditingStyle?: (style: Partial<ToolStyle> | null) => void;
  /** Ctrl/Cmd+B, I or U pressed while typing. */
  onFormatShortcut?: (key: "bold" | "italic" | "underline") => void;
  /** Show the annotations without editing them (View mode). */
  readOnly?: boolean;
  /** The real text of Bangla and other complex scripts in the PDF (/ActualText). */
  actualTexts?: ActualTextSource;
}

interface Editing {
  annotation: TextAnnotation | TextEditAnnotation | NoteAnnotation;
  isNew: boolean;
  value: string;
}

type Drag =
  | { mode: "move"; start: Point; original: Annotation; moved: boolean }
  | { mode: "resize"; handle: ResizeHandle; original: Annotation; moved: boolean }
  | { mode: "draw" };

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
  onOpen,
  registerViewport,
  styleChange = null,
  onEditingStyle,
  onFormatShortcut,
  readOnly = false,
  actualTexts,
}: AnnotationLayerProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [draft, setDraft] = useState<Annotation | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [textRuns, setTextRuns] = useState<TextRun[] | null>(null);
  const [reading, setReading] = useState<"reading" | "failed" | null>(null);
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
    const onScreen = new AbortController();
    loadTextRuns(page, actualTexts, async () => {
      // Reading takes a moment per page, so only pages that are looked at are read.
      if (layerRef.current) await untilVisible(layerRef.current, onScreen.signal);
      if (!cancelled) setReading("reading");
    })
      .then((runs) => {
        if (cancelled) return;
        setTextRuns(runs);
        setReading(null);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        logError("Text of the page could not be read:", error);
        setTextRuns([]);
        setReading("failed");
      });
    return () => {
      cancelled = true;
      onScreen.abort();
      setReading(null);
    };
  }, [actualTexts, page, readOnly, textRuns, tool]);

  useEffect(() => setTextRuns(null), [page]);

  // Fonts that come with the app (and the Bangla font for Bangla text) are loaded on demand.
  useEffect(() => {
    const items: Annotation[] = [...annotations];
    if (editing) items.push(editing.annotation);
    for (const item of items) {
      if (item.kind !== "text" && item.kind !== "textEdit") continue;
      const text = item.id === editing?.annotation.id ? editing.value : item.text;
      void ensureWebFontsFor(text, textFormat(item));
    }
  }, [annotations, editing]);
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
    const { isNew, value } = current;
    // Formatting changed from the toolbar while typing is already in the saved item.
    const annotation = isNew
      ? current.annotation
      : ((annotations.find((item) => item.id === current.annotation.id) as
          | Editing["annotation"]
          | undefined) ?? current.annotation);
    setEditing(null);
    if (annotation.kind === "text") {
      const next: TextAnnotation = {
        ...annotation,
        text: value,
        width: textWidth(value, annotation.fontSize, textFormat(annotation)),
      };
      if (!isMeaningful(next)) {
        if (!isNew) onRemove(annotation.id);
      } else if (isNew) {
        onAdd(next);
        onSelect(next.id);
      } else if (value !== annotation.text) onChange(next);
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
      const original = current.annotation as TextEditAnnotation;
      const restyled =
        JSON.stringify(textFormat(annotation)) !== JSON.stringify(textFormat(original)) ||
        annotation.color !== original.color ||
        annotation.fontSize !== original.fontSize;
      if (isNew && text === annotation.text && !restyled) return;
      const next = withTextWidth({ ...annotation, text });
      if (isNew) {
        onAdd(next);
        onSelect(text.trim() ? next.id : null);
      } else if (text !== annotation.text) onChange(next);
    }
  };

  const commitRef = useRef(commitEditing);
  commitRef.current = commitEditing;

  // Picking another tool finishes the text being typed.
  useEffect(() => {
    commitRef.current();
  }, [tool]);

  // A click anywhere outside the open editor saves it. The click only finishes the edit: it
  // does not also start a new note or text box (on this page or another). This does not rely
  // on the editor's blur event, which some webviews do not fire for such clicks.
  const isEditing = editing !== null;
  useEffect(() => {
    if (!isEditing) return;
    const onPointerDownOutside = (event: globalThis.PointerEvent) => {
      const target = event.target as Element | null;
      if (target && editorRef.current?.contains(target)) return;
      // Formatting controls change the text being typed; they do not finish it.
      if (target?.closest(".edit-toolbar .text-format")) return;
      commitRef.current();
      if (target?.closest(".annotation-layer")) event.stopPropagation();
    };
    document.addEventListener("pointerdown", onPointerDownOutside, true);
    return () => document.removeEventListener("pointerdown", onPointerDownOutside, true);
  }, [isEditing]);

  // A toolbar change while typing new text applies to it at once.
  useEffect(() => {
    if (!styleChange) return;
    setEditing((previous) => {
      if (!previous || previous.annotation.kind === "note") return previous;
      if (styleChange.insert) {
        const field = editorRef.current as HTMLTextAreaElement | null;
        const start = field?.selectionStart ?? previous.value.length;
        const end = field?.selectionEnd ?? start;
        const caret = start + styleChange.insert.length;
        requestAnimationFrame(() => {
          field?.focus();
          field?.setSelectionRange(caret, caret);
        });
        return {
          ...previous,
          value: previous.value.slice(0, start) + styleChange.insert + previous.value.slice(end),
        };
      }
      if (styleChange.textCase) {
        return { ...previous, value: applyTextCase(previous.value, styleChange.textCase) };
      }
      if (!previous.isNew) return previous;
      const annotation = previous.annotation;
      return {
        ...previous,
        annotation: { ...annotation, ...textChanges(annotation, styleChange.change) } as
          | TextAnnotation
          | TextEditAnnotation,
      };
    });
  }, [styleChange]);

  // Existing text being typed is changed in place, so show the latest saved formatting.
  const liveEditing: Editing["annotation"] | null = editing
    ? editing.isNew
      ? editing.annotation
      : ((annotations.find((item) => item.id === editing.annotation.id) as
          | Editing["annotation"]
          | undefined) ?? editing.annotation)
    : null;

  const editingStyleKey =
    liveEditing && liveEditing.kind !== "note" ? JSON.stringify(styleFromText(liveEditing)) : "";
  // Every page has a layer; only the one with open text reports, so others do not clear it.
  const reportedStyle = useRef(false);
  useEffect(() => {
    if (!editingStyleKey && !reportedStyle.current) return;
    reportedStyle.current = Boolean(editingStyleKey);
    onEditingStyle?.(editingStyleKey ? (JSON.parse(editingStyleKey) as Partial<ToolStyle>) : null);
  }, [editingStyleKey, onEditingStyle]);
  useEffect(
    () => () => {
      if (reportedStyle.current) onEditingStyle?.(null);
    },
    [onEditingStyle],
  );

  /** Background and text colour under a box of the page, read from the rendered canvas. */
  const sampleColors = (box: Box): (SampledColors & { image?: string }) | null => {
    const layer = layerRef.current;
    const canvas = layer
      ?.closest(".pdf-page")
      ?.querySelector<HTMLCanvasElement>("canvas.pdf-page-canvas");
    const context = canvas?.getContext("2d", { willReadFrequently: true });
    if (!layer || !canvas || !context || !layer.clientWidth) return null;
    const ratio = canvas.width / layer.clientWidth;
    const view = boxToView(box);
    const left = Math.max(0, Math.floor(view.left * ratio));
    const top = Math.max(0, Math.floor(view.top * ratio));
    const width = Math.min(canvas.width - left, Math.ceil(view.width * ratio));
    const height = Math.min(canvas.height - top, Math.ceil(view.height * ratio));
    if (width < 2 || height < 2) return null;
    try {
      const pixels = context.getImageData(left, top, width, height);
      const colors = sampleTextColors(pixels);
      if (isPlainBackground(pixels, colors.background)) return colors;
      // A gradient or picture behind the text: cover it with the surroundings, not a flat box.
      const patch = document.createElement("canvas");
      patch.width = width;
      patch.height = height;
      const patchContext = patch.getContext("2d");
      if (!patchContext) return colors;
      patchContext.putImageData(new ImageData(paintOutText(pixels), width, height), 0, 0);
      return { ...colors, image: patch.toDataURL("image/png") };
    } catch {
      return null;
    }
  };

  /**
   * The cover box of a Bangla line, widened to where its letters really end on the rendered
   * page: PDFs often give such lines less width than their vowel signs and joined letters take.
   */
  const coverOfRun = (run: TextRun, background: string): Box => {
    const box = run.box;
    if (!BENGALI.test(run.text) || rotation % 360 !== 0) return box;
    const layer = layerRef.current;
    const canvas = layer
      ?.closest(".pdf-page")
      ?.querySelector<HTMLCanvasElement>("canvas.pdf-page-canvas");
    const context = canvas?.getContext("2d", { willReadFrequently: true });
    if (!layer || !canvas || !context || !layer.clientWidth) return box;
    const ratio = canvas.width / layer.clientWidth;
    const view = boxToView(box);
    const pixelsPerPoint = (view.width / (box[2] - box[0])) * ratio;
    const left = Math.floor((view.left + view.width) * ratio);
    const top = Math.max(0, Math.floor(view.top * ratio));
    const width = Math.min(canvas.width - left, Math.ceil(run.fontSize * 1.5 * pixelsPerPoint));
    const height = Math.min(canvas.height - top, Math.ceil(view.height * ratio));
    if (width < 2 || height < 2 || !(pixelsPerPoint > 0)) return box;
    try {
      const reach = inkReach(
        context.getImageData(left, top, width, height),
        background,
        Math.ceil(run.fontSize * 0.15 * pixelsPerPoint),
      );
      return reach ? [box[0], box[1], box[2] + reach / pixelsPerPoint + 1, box[3]] : box;
    } catch {
      return box;
    }
  };

  /** The original line of text at a point, unless it has been replaced already. */
  const runAt = (point: Point) =>
    textRuns
      ? lastWhere(
          textRuns,
          (run) =>
            insideBox(point, run.box) &&
            !annotations.some(
              (item) =>
                item.kind === "textEdit" &&
                insideBox([run.x + run.width / 2, run.baseline + run.fontSize * 0.2], item.cover),
            ),
        )
      : undefined;

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || editing || readOnly) return;
    const point = toPdf(event);

    const grip = (event.target as Element).closest<SVGElement>("[data-handle]");
    if (grip && selected) {
      const handle = resizeHandles(selected)[Number(grip.dataset.handle)];
      drag.current = { mode: "resize", handle, original: selected, moved: false };
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }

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
            font: style.font,
            bold: style.bold,
            italic: style.italic,
            underline: style.underline,
            strike: style.strike,
            align: style.align,
            background: style.background,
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
          (annotation) =>
            annotation.kind === "textEdit" && insideBox(point, annotationBounds(annotation)),
        );
        if (existing?.kind === "textEdit") {
          startEditing(existing, false);
          break;
        }
        const run = runAt(point);
        if (run) {
          // Match the page: cover with its background, write in the original's colour and style.
          const colors = sampleColors(run.box);
          // A painted cover (picture behind the text) is made for the box as it is.
          const cover = colors?.image ? run.box : coverOfRun(run, colors?.background ?? "#ffffff");
          startEditing(
            {
              ...base,
              color: run.color ?? colors?.text ?? "#000000",
              background: colors?.background ?? "#ffffff",
              coverImage: colors?.image,
              fitWidth: run.width,
              originalText: run.text,
              kind: "textEdit",
              cover,
              x: run.x,
              baseline: run.baseline,
              fontSize: run.fontSize,
              font: run.font,
              // The PDF's own font; else the same font, or its look-alike, on this computer.
              fontFace: run.face ?? matchInstalledFamily(cachedSystemFonts(), run.fontName),
              fallbackFace: run.face
                ? matchInstalledFamily(cachedSystemFonts(), run.fontName)
                : null,
              bold: run.bold,
              italic: run.italic,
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
        const run = runAt(toPdf(event)) ?? null;
        if (run !== hoverRun) setHoverRun(run);
      }
      return;
    }
    const point = toPdf(event);
    if (current.mode === "resize") {
      current.moved = true;
      setDraft(resizeAnnotation(current.original, current.handle, point));
      return;
    }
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
    if (current.mode !== "draw") {
      if (current.moved) onChange(draft.kind === "text" ? withTextWidth(draft) : draft);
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
    } else if (hit?.kind === "equation") {
      onOpen?.(hit);
    }
  };

  // While an item is being moved or edited, draw the moved copy instead of the original.
  const shown = useMemo(() => {
    const hiddenId =
      editing && !editing.isNew && editing.annotation.kind !== "note"
        ? editing.annotation.id
        : draft && drag.current && drag.current.mode !== "draw"
          ? draft.id
          : null;
    const list = annotations.filter((annotation) => annotation.id !== hiddenId);
    if (draft) {
      // A moved item keeps its place among the others.
      const place = annotations.findIndex((annotation) => annotation.id === draft.id);
      list.splice(place < 0 ? list.length : place, 0, draft);
    }
    // The cover over old text stays while its new text is typed, wherever that stands.
    const edited = annotations.find((annotation) => annotation.id === hiddenId);
    if (editing && edited?.kind === "textEdit") list.push({ ...edited, text: "" });
    // The same order as in the saved page: covers, then pictures and formulas, then the rest.
    const layer = (item: Annotation) =>
      item.kind === "textEdit" ? 0 : item.kind === "image" || item.kind === "equation" ? 1 : 2;
    return list.sort((a, b) => layer(a) - layer(b));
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
        const fill = textFormat(annotation).background ?? "#ffffff";
        if (annotation.coverImage) {
          // Shapes are drawn in PDF space (y up), so flip the picture back upright.
          return (
            <g key={key} transform={`translate(0 ${y1 + y2}) scale(1 -1)`}>
              <image
                href={annotation.coverImage}
                x={x1}
                y={y1}
                width={x2 - x1}
                height={y2 - y1}
                preserveAspectRatio="none"
              />
            </g>
          );
        }
        return <rect key={key} x={x1} y={y1} width={x2 - x1} height={y2 - y1} fill={fill} />;
      }
      case "image": {
        const [a, b, c, d, e, f] = uprightMatrix(annotation.box, annotation.turn);
        return (
          <image
            key={key}
            href={annotation.src}
            width={1}
            height={1}
            preserveAspectRatio="none"
            // Pictures are drawn downwards from their top, the page upwards from its bottom.
            transform={`matrix(${[a, b, -c, -d, e + c, f + d].join(" ")})`}
          />
        );
      }
      case "equation": {
        const [a, b, c, d, e, f] = uprightMatrix(annotation.box, annotation.turn);
        const [width, height] = annotation.size;
        return (
          <path
            key={key}
            d={annotation.path}
            fill={stroke}
            transform={`matrix(${[a / width, b / width, c / height, d / height, e, f].join(" ")})`}
          />
        );
      }
      case "text": {
        const background = textFormat(annotation).background;
        if (!background) return null;
        const [x1, y1, x2, y2] = annotationBounds(annotation);
        const pad = Math.max(2, annotation.fontSize * 0.2);
        return (
          <rect
            key={key}
            x={x1 - pad}
            y={y1 - pad}
            width={x2 - x1 + pad * 2}
            height={y2 - y1 + pad * 2}
            fill={background}
          />
        );
      }
      default:
        return null;
    }
  };

  const renderText = (annotation: Annotation): ReactNode => {
    if (annotation.kind !== "text" && annotation.kind !== "textEdit") return null;
    const format = textFormat(annotation);
    const css = cssTextStyle(format);
    const lines = annotation.kind === "text" ? textLines(annotation.text) : [annotation.text];
    const boxWidth =
      annotation.kind === "text" ? textWidth(annotation.text, annotation.fontSize, format) : 0;
    const stretch =
      annotation.kind === "textEdit"
        ? fitScale(
            annotation.fitWidth,
            measureText(annotation.originalText ?? annotation.text, annotation.fontSize, format),
          )
        : 1;
    return (
      <g
        key={annotation.id}
        fill={annotation.color}
        fontFamily={css.fontFamily}
        fontWeight={css.fontWeight}
        fontStyle={css.fontStyle}
        fontSize={annotation.fontSize * scale}
        letterSpacing={format.letterSpacing ? format.letterSpacing * scale : undefined}
      >
        {lines.map((line, index) => {
          const baseline =
            annotation.kind === "text"
              ? lineBaseline(annotation.y, annotation.fontSize, index, format.lineHeight)
              : annotation.baseline;
          const lineWidth = measureText(line, annotation.fontSize, format);
          const offset =
            format.align === "center"
              ? (boxWidth - lineWidth) / 2
              : format.align === "right"
                ? boxWidth - lineWidth
                : 0;
          const [x, y] = toView([annotation.x + offset, baseline]);
          return (
            <text
              key={index}
              x={x}
              y={y}
              xmlSpace="preserve"
              textDecoration={css.textDecoration}
              transform={
                [
                  rotation ? `rotate(${rotation} ${x} ${y})` : "",
                  stretch !== 1
                    ? `translate(${x} ${y}) scale(${stretch} 1) translate(${-x} ${-y})`
                    : "",
                ]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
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
    if (!editing || !liveEditing) return undefined;
    const { value } = editing;
    const annotation = liveEditing;
    if (annotation.kind === "note") return undefined;
    const format = textFormat(annotation);
    const css = cssTextStyle(format);
    const widthInPoints = textWidth(value || " ", annotation.fontSize, format);
    const box =
      annotation.kind === "text"
        ? boxToView(annotationBounds({ ...annotation, text: value || " ", width: widthInPoints }))
        : boxToView(annotationBounds({ ...annotation, text: value }));
    return {
      left: box.left,
      top: box.top,
      width: Math.max(box.width, (widthInPoints + annotation.fontSize) * scale) + 8,
      minHeight: box.height,
      fontSize: annotation.fontSize * scale,
      ...css,
      textAlign: format.align,
      lineHeight: format.lineHeight,
      letterSpacing: format.letterSpacing ? format.letterSpacing * scale : undefined,
      color: annotation.color,
      background: format.background ?? undefined,
      ...(annotation.kind === "textEdit" &&
      annotation.coverImage &&
      insideBox([annotation.x, annotation.baseline], annotation.cover)
        ? {
            backgroundImage: `url(${annotation.coverImage})`,
            backgroundSize: `${box.width}px ${box.height}px`,
            backgroundRepeat: "no-repeat",
          }
        : {}),
    };
  };

  const onEditorKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Ctrl/Cmd+F opens search from anywhere, even while typing.
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") return;
    event.stopPropagation();
    if ((event.metaKey || event.ctrlKey) && !event.altKey) {
      const key = event.key.toLowerCase();
      const format =
        key === "b" ? "bold" : key === "i" ? "italic" : key === "u" ? "underline" : null;
      if (format) {
        event.preventDefault();
        onFormatShortcut?.(format);
        return;
      }
    }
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

  /** The outline, handles and remove button of the selected item. */
  const selection = selected && !editing && !readOnly ? selected : null;
  const selectionBox = selection ? boxToView(annotationBounds(selection)) : null;
  const handlePoint = (annotation: Annotation, handle: ResizeHandle): Point => {
    if (typeof handle === "string") {
      return annotation.kind === "line" || annotation.kind === "arrow"
        ? toView(annotation[handle])
        : [0, 0];
    }
    const [x1, y1, x2, y2] = annotationBounds(annotation);
    return toView([
      handle.x < 0 ? x1 : handle.x > 0 ? x2 : (x1 + x2) / 2,
      handle.y < 0 ? y1 : handle.y > 0 ? y2 : (y1 + y2) / 2,
    ]);
  };
  const handleCursor = (handle: ResizeHandle): string => {
    if (typeof handle === "string") return "move";
    const sideways = rotation % 180 !== 0;
    if (handle.x === 0) return sideways ? "ew-resize" : "ns-resize";
    if (handle.y === 0) return sideways ? "ns-resize" : "ew-resize";
    return (handle.x === handle.y) !== sideways ? "nesw-resize" : "nwse-resize";
  };
  const removeSelection = (annotation: Annotation) => {
    onRemove(annotation.id);
    onSelect(null);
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
        {selection && outline(annotationBounds(selection), "ann-selection")}
        {selection &&
          resizeHandles(selection).map((handle, index) => {
            const [x, y] = handlePoint(selection, handle);
            return (
              <g
                key={index}
                className="ann-handle"
                data-handle={index}
                style={{ cursor: handleCursor(handle) }}
              >
                <circle cx={x} cy={y} r={11} className="ann-handle-area" />
                <rect x={x - 4.5} y={y - 4.5} width={9} height={9} rx={2.5} />
              </g>
            );
          })}
      </svg>

      {selection && selectionBox && !draft && (
        <button
          className="ann-remove"
          aria-label="Remove"
          data-shortcut="Delete"
          style={{
            left: Math.min(viewport.width - 26, selectionBox.left + selectionBox.width + 8),
            top: Math.max(2, selectionBox.top - 28),
          }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => removeSelection(selection)}
        >
          <X size={14} />
        </button>
      )}

      {reading && tool === "editText" && !readOnly && (
        <p className={`page-reading${reading === "failed" ? " is-failed" : ""}`} role="status">
          {reading === "reading"
            ? "Reading the text of this page…"
            : "The text of this page could not be read."}
        </p>
      )}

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
          onBlur={(event) => {
            // Moving to a formatting control keeps the text open.
            const next = event.relatedTarget as Element | null;
            if (next?.closest(".edit-toolbar .text-format")) return;
            commitEditing();
          }}
        />
      )}
    </div>
  );
}
