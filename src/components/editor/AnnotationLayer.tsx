import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from "react";
import { loadPageObjects, loadPictureRuns, loadTextRuns, untilVisible } from "./textRuns";
import type { TextRun } from "./textRuns";
import {
  boxOfItem,
  editOfRun,
  isReplaced as isItemReplaced,
  isRunReplaced,
  itemAt,
  liftItems,
  pageItems,
} from "./pageItems";
import type { Lifted } from "./pageItems";
import {
  annotationBounds,
  arrowHead,
  createAnnotationId,
  cssTextStyle,
  fitScale,
  hitTest,
  hitsAnnotation,
  isMeaningful,
  isRemoved,
  lineBaseline,
  NOTE_SIZE,
  normalizeBox,
  pageCover,
  resizeAnnotation,
  resizeHandles,
  simplifyStroke,
  textFormat,
  textLines,
  translateAnnotation,
  unionBoxes,
  uprightMatrix,
  withCarried,
  withChanges,
} from "../../lib/annotations";
import type {
  Annotation,
  Box,
  NoteAnnotation,
  Point,
  ResizeHandle,
  TextAnnotation,
  TextEditAnnotation,
  TextFormat,
} from "../../lib/annotations";
import { ScanText, X } from "lucide-react";
import { canWriteIn, isAddedPicture } from "../../lib/pictureInPage";
import { onPictureTextChange, readPictureAt } from "../../lib/ocr/pictureText";
import { usePreferencesStore } from "../../store/preferencesStore";
import { viewerCovered } from "../../lib/viewerCovered";
import { baselineDepth, measureText, textWidth, withTextWidth } from "../../lib/measureText";
import { eraseInk } from "../../lib/eraser";
import { onFinishTyping } from "../../lib/pendingTyping";
import { coverForLine } from "../../lib/pageBackground";
import { coverBoxes } from "../../lib/pageObjects";
import type { PageObject } from "../../lib/pageObjects";
import { isPickingColor } from "../../lib/pickColor";
import { ensureWebFontsFor } from "../../lib/systemFonts";
import { logError } from "../../lib/log";
import type { PDFPageProxy } from "../../lib/pdfjs";
import type { ActualTextSource } from "../../lib/convert/actualText";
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
  /** Items of one page, also of those that the page had already. */
  selectedIds: readonly string[];
  onSelect: (ids: string[]) => void;
  /** Change and add several items and remove others, as one step. */
  onCommit: (changed: Annotation[], removed?: string[]) => void;
  /** Goes up each time everything on this page is to be selected. */
  selectAll?: number;
  onAdd: (annotation: Annotation) => void;
  onChange: (annotation: Annotation) => void;
  onRemove: (id: string) => void;
  /** Pen drawings changed by the eraser, as one step; null for those it erased altogether. */
  onErase: (changed: ReadonlyMap<string, Annotation | null>) => void;
  /** An item was double-clicked that is changed in a dialog (a formula). */
  onOpen?: (annotation: Annotation) => void;
  /** Write a picture the user added into the page now, so its text is read. */
  onReadPicture?: (id: string) => void;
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
  | { mode: "move"; start: Point; moved: boolean; /** Selected alone by a click. */ id: string }
  | { mode: "resize"; handle: ResizeHandle; moved: boolean }
  | { mode: "marquee"; start: Point; keep: string[] }
  | { mode: "draw" }
  | { mode: "erase"; last: Point };

/** The last item matching `test` (topmost when drawn in order). */
function lastWhere<T>(items: readonly T[], test: (item: T) => boolean): T | undefined {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (test(items[index])) return items[index];
  }
  return undefined;
}

/** A change of the selected items that is not kept yet, such as while they are dragged. */
interface Change {
  ids: string[];
  /** The place of an item as it changes, from the place it had. */
  apply: <T extends Annotation>(item: T) => T;
}

const NOTHING_LIFTED: Lifted = { items: [], unseen: [], broken: [], attached: [] };
/** Arrow keys move by this many points, and by ten times as many with Shift. */
const NUDGE = 1;
/** Steps with the arrow keys that follow each other this fast are one step of the history. */
const NUDGE_PAUSE = 450;

const touches = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

const NOTHING_ERASED: ReadonlyMap<string, Annotation | null> = new Map();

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
  selectedIds,
  onSelect,
  onCommit,
  selectAll = 0,
  onAdd,
  onChange,
  onRemove,
  onErase,
  onOpen,
  onReadPicture,
  registerViewport,
  styleChange = null,
  onEditingStyle,
  onFormatShortcut,
  readOnly = false,
  actualTexts,
}: AnnotationLayerProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  /** Lines of text that cannot be seen: they lie under the cover of an edit that was saved. */
  const hiddenRuns = useRef(new WeakSet<TextRun>());
  const drag = useRef<Drag | null>(null);
  const [draft, setDraft] = useState<Annotation | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [textRuns, setTextRuns] = useState<TextRun[] | null>(null);
  /** Lines of text in pictures, on pages with text of their own. */
  const [pictureRuns, setPictureRuns] = useState<TextRun[]>([]);
  const [objects, setObjects] = useState<PageObject[]>([]);
  /** Items of the page that cannot be seen, so they cannot be selected. */
  const [unseen, setUnseen] = useState<ReadonlySet<string>>(new Set());
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [marquee, setMarquee] = useState<Box | null>(null);
  const [change, setChange] = useState<Change | null>(null);
  /** Items taken off the page for `change`, in their old place. */
  const [lifted, setLifted] = useState<Lifted>(NOTHING_LIFTED);
  const [reading, setReading] = useState<"reading" | "failed" | null>(null);
  const [hoverRun, setHoverRun] = useState<TextRun | null>(null);
  /** Pen drawings as the eraser leaves them, until the mouse button is released. */
  const [erased, setErased] = useState<ReadonlyMap<string, Annotation | null>>(NOTHING_ERASED);
  const [eraserAt, setEraserAt] = useState<Point | null>(null);
  const [hoverNoteId, setHoverNoteId] = useState<string | null>(null);

  const scale = viewport.scale;
  const rotation = viewport.rotation;

  useEffect(() => {
    registerViewport(pageNumber, viewport);
    return () => registerViewport(pageNumber, null);
  }, [pageNumber, registerViewport, viewport]);

  // The original text is only needed by the tools that change it.
  const needsText = !readOnly && (tool === "editText" || tool === "select");
  useEffect(() => {
    if (!needsText || textRuns) return;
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
  }, [actualTexts, needsText, page, textRuns]);

  useEffect(() => {
    setTextRuns(null);
    setPictureRuns([]);
    setObjects([]);
    setUnseen(new Set());
  }, [page]);

  // The text in pictures, when the page has other text too.
  const readsPictures = !readOnly && tool === "editText" && textRuns !== null;
  /** Goes up when a picture of the page was read on its own, so its lines are taken again. */
  const [picturesRead, setPicturesRead] = useState(0);
  useEffect(
    () => onPictureTextChange((changed) => changed === page && setPicturesRead((n) => n + 1)),
    [page],
  );
  const picturesOn = usePreferencesStore((state) => state.preferences.readPictures);
  const [readingPicture, setReadingPicture] = useState<string | null>(null);
  const pageRuns = useRef<TextRun[]>([]);
  pageRuns.current = textRuns ?? [];
  useEffect(() => {
    if (!readsPictures) return;
    let cancelled = false;
    const onScreen = new AbortController();
    const timer = window.setTimeout(() => !cancelled && setReading("reading"), 500);
    (async () => {
      if (layerRef.current) await untilVisible(layerRef.current, onScreen.signal);
      const runs = await loadPictureRuns(page, pageRuns.current);
      if (cancelled) return;
      setPictureRuns(runs);
      setReading(null);
    })()
      .catch((error: unknown) => {
        if (cancelled) return;
        logError("Text in the pictures of the page could not be read:", error);
        setReading("failed");
      })
      .finally(() => window.clearTimeout(timer));
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      onScreen.abort();
      setReading(null);
    };
  }, [page, readsPictures, picturesRead]);

  // Pictures and drawings, and what earlier edits have covered.
  const selects = !readOnly && tool === "select";
  useEffect(() => {
    if (!selects) return;
    let cancelled = false;
    loadPageObjects(page)
      .then((found) => !cancelled && setObjects(found))
      .catch((error: unknown) => logError("The pictures of a page could not be found:", error));
    return () => {
      cancelled = true;
    };
  }, [page, selects]);
  useEffect(() => {
    if (!selects || !textRuns) return;
    let cancelled = false;
    (async () => {
      const operators = await page.getOperatorList();
      const covers = coverBoxes(
        operators.fnArray,
        operators.argsArray as unknown[][],
        page.view as Box,
      );
      const under = textRuns.filter(
        (run) => !hiddenRuns.current.has(run) && covers.some((cover) => touches(cover, run.box)),
      );
      const nothing = { lines: [], objects: [] };
      for (const run of under) {
        const behind = await coverForLine(page, run, textRuns, nothing, 2);
        if (cancelled) return;
        if (behind?.hidden) hiddenRuns.current.add(run);
        else if (behind?.partlyHidden && run.pieces) {
          const { pieces } = run;
          // Its pieces are looked at in the next round.
          setTextRuns(textRuns.flatMap((item) => (item === run ? pieces : [item])));
          return;
        }
      }
      if (under.length > 0) setUnseen((previous) => new Set(previous));
    })().catch((error: unknown) => logError("Covered text could not be told apart:", error));
    return () => {
      cancelled = true;
    };
  }, [page, selects, textRuns]);

  const allItems = useMemo(
    () => (selects ? pageItems(pageNumber, textRuns ?? [], objects) : []),
    [objects, pageNumber, selects, textRuns],
  );
  /** What the page had already and is still as it was. */
  const items = useMemo(
    () =>
      allItems.filter(
        (item) =>
          !unseen.has(item.id) &&
          !(item.run && hiddenRuns.current.has(item.run)) &&
          !isItemReplaced(item, annotations),
      ),
    [allItems, annotations, unseen],
  );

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
    onSelect(isNew ? [] : [annotation.id]);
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
        onSelect([next.id]);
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
        onSelect(text.trim() ? [next.id] : []);
      } else if (text !== annotation.text) onChange(next);
    }
  };

  const commitRef = useRef(commitEditing);
  commitRef.current = commitEditing;

  // Picking another tool finishes the text being typed, and so do saving, closing and quitting.
  useEffect(() => {
    commitRef.current();
  }, [tool]);
  useEffect(() => onFinishTyping(() => commitRef.current()), []);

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
      if (target?.closest(".edit-toolbar .text-format, .google-fonts, .color-dropper")) return;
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

  const editableRuns = useMemo(
    () => textRuns && [...textRuns, ...(tool === "editText" ? pictureRuns : [])],
    [pictureRuns, textRuns, tool],
  );
  const isReplaced = (run: TextRun) => isRunReplaced(run, annotations);

  /** The original line of text at a point, unless it has been replaced already. */
  const runAt = (point: Point, runs = editableRuns) =>
    runs
      ? lastWhere(
          runs,
          (run) => insideBox(point, run.box) && !hiddenRuns.current.has(run) && !isReplaced(run),
        )
      : undefined;

  /** What the page shows without the items that edits have hidden. */
  const alreadyHidden = (runs: TextRun[]) => ({
    lines: runs.filter(isReplaced),
    objects: allItems.flatMap((item) =>
      item.object && isItemReplaced(item, annotations) ? [item.object] : [],
    ),
  });

  /** The line that was clicked last; its text opens once the page behind it is known. */
  const opening = useRef<TextRun | null>(null);
  useEffect(
    () => () => {
      opening.current = null;
    },
    [page, tool],
  );

  /** Type in place of a line of the page: the same spot, font, size and colour. */
  const openRun = async (
    run: TextRun,
    base: { id: string; page: number },
    point: Point,
    runs = editableRuns,
  ): Promise<void> => {
    if (!runs || opening.current === run) return;
    opening.current = run;
    const behind = await coverForLine(
      page,
      run,
      runs,
      alreadyHidden(runs),
      scale * (window.devicePixelRatio || 1),
    );
    if (opening.current !== run) return;
    opening.current = null;
    if (behind?.hidden) {
      hiddenRuns.current.add(run);
      setHoverRun(null);
      const below = runAt(point, runs);
      if (below) await openRun(below, base, point, runs);
      return;
    }
    if (behind?.partlyHidden && run.pieces) {
      // An earlier edit covers part of the line, so its pieces are no longer one text.
      const { pieces } = run;
      const split = (list: TextRun[]) => list.flatMap((item) => (item === run ? pieces : [item]));
      const apart = split(runs);
      setTextRuns((previous) => previous && split(previous));
      setHoverRun(null);
      const piece = runAt(point, apart);
      if (piece) await openRun(piece, base, point, apart);
      return;
    }
    startEditing(editOfRun(run, behind, base), true);
  };

  const eraserRadius = style.eraser === "line" ? tolerance : style.width / 2;
  const erase = (from: Point, to: Point) =>
    setErased((previous) => {
      const next = new Map(previous);
      for (const item of annotations) {
        const current = next.has(item.id) ? next.get(item.id) : item;
        if (current?.kind !== "ink") continue;
        const left = eraseInk(current, from, to, eraserRadius, style.eraser ?? "part");
        if (left !== current) next.set(item.id, left);
      }
      return next;
    });

  /** The selected items on this page: ids of annotations, and of what the page had already. */
  const selectedHere = useMemo(() => {
    const ids = new Set([...annotations, ...items].map((item) => item.id));
    return selectedIds.filter((id) => ids.has(id));
  }, [annotations, items, selectedIds]);
  const selectionRef = useRef(selectedHere);
  selectionRef.current = selectedHere;

  /** The taking of items off the page for the change that is going on. */
  const lifting = useRef<Promise<Lifted> | null>(null);
  /** The change is being kept: nothing else can start until that is done. */
  const settling = useRef(false);
  const changeRef = useRef(change);
  changeRef.current = change;

  /** Take the chosen items that the page had off it. Those changed before need nothing. */
  const lift = (ids: readonly string[]): Promise<Lifted> | Lifted => {
    const chosen = items.filter((item) => ids.includes(item.id));
    if (chosen.length === 0) return NOTHING_LIFTED;
    const zoom = scale * (window.devicePixelRatio || 1);
    const usable = allItems.filter(
      (item) => items.includes(item) || isItemReplaced(item, annotations),
    );
    return liftItems(page, chosen, usable, annotations, zoom);
  };

  const beginChange = (next: Change) => {
    setHoverId(null);
    if (!changeRef.current) {
      const taken = lift(next.ids);
      if (taken instanceof Promise) {
        const running = taken.catch((error: unknown) => {
          logError("Items could not be taken off the page:", error);
          return { ...NOTHING_LIFTED, unseen: [] };
        });
        lifting.current = running;
        void running.then((result) => lifting.current === running && setLifted(result));
      }
    }
    changeRef.current = next;
    setChange(next);
  };

  /** Items that cannot be seen are not offered again; lines in parts are offered by the part. */
  const learn = ({ unseen: lost, broken }: Lifted) => {
    if (lost.length > 0) setUnseen((previous) => new Set([...previous, ...lost]));
    if (broken.length > 0) {
      setTextRuns(
        (previous) =>
          previous?.flatMap((run) => (broken.includes(run) ? (run.pieces ?? [run]) : [run])) ??
          null,
      );
    }
  };

  const annotationsRef = useRef(annotations);
  annotationsRef.current = annotations;
  /** Keep the change that is going on, or with `remove` take the selected items away. */
  const keepChange = (remove = false) => {
    const current = changeRef.current;
    if (!current || settling.current) return;
    const keep = (taken: Lifted) => {
      const { ids, apply } = current;
      const ready = [...taken.items, ...taken.attached];
      if (remove) {
        const there = new Set([...annotationsRef.current, ...ready].map((item) => item.id));
        onCommit(
          ready,
          ids.filter((id) => there.has(id)),
        );
        onSelect([]);
      } else {
        const all = withChanges(annotationsRef.current, ready);
        const moving = withCarried(all, ids);
        const changed = all.filter((item) => moving.has(item.id)).map((item) => apply(item));
        onCommit([...ready.filter((item) => !moving.has(item.id)), ...changed]);
      }
      learn(taken);
      lifting.current = null;
      settling.current = false;
      changeRef.current = null;
      setChange(null);
      setLifted(NOTHING_LIFTED);
    };
    if (lifting.current) {
      settling.current = true;
      void lifting.current.then(keep);
    } else keep(NOTHING_LIFTED);
  };
  const keepRef = useRef(keepChange);
  keepRef.current = keepChange;

  const removeSelected = () => {
    if (settling.current) return;
    if (changeRef.current) keepChange();
    if (settling.current) return;
    beginChange({ ids: selectionRef.current, apply: (item) => item });
    keepChange(true);
  };

  // The arrow keys move the selection; a few steps in a row are one change.
  const nudge = useRef({ x: 0, y: 0, timer: 0 });
  const endNudge = () => {
    if (!nudge.current.timer) return;
    window.clearTimeout(nudge.current.timer);
    nudge.current = { x: 0, y: 0, timer: 0 };
    keepRef.current();
  };
  const endNudgeRef = useRef(endNudge);
  endNudgeRef.current = endNudge;
  const nudgeBy = (right: number, down: number) => {
    if (settling.current || drag.current) return;
    const [x0, y0] = viewport.convertToPdfPoint(0, 0);
    const [x1, y1] = viewport.convertToPdfPoint(right * scale, down * scale);
    const { current } = nudge;
    current.x += x1 - x0;
    current.y += y1 - y0;
    const { x, y } = current;
    window.clearTimeout(current.timer);
    current.timer = window.setTimeout(() => endNudgeRef.current(), NUDGE_PAUSE);
    beginChange({
      ids: changeRef.current?.ids ?? selectionRef.current,
      apply: (item) => translateAnnotation(item, x, y),
    });
  };
  // Saving, closing and quitting keep the last steps too.
  useEffect(() => onFinishTyping(() => endNudgeRef.current()), []);

  const onKey = (event: globalThis.KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    if (viewerCovered() || target?.closest("input, textarea, select, [role=menu]")) return;
    if (event.ctrlKey || event.metaKey || event.altKey) {
      endNudge();
      return;
    }
    const step = NUDGE * (event.shiftKey ? 10 : 1);
    const ways: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      endNudge();
      removeSelected();
    } else if (ways[event.key]) {
      event.preventDefault();
      nudgeBy(...ways[event.key]);
    }
  };
  const onKeyRef = useRef(onKey);
  onKeyRef.current = onKey;
  const takesKeys = selects && selectedHere.length > 0 && editing === null;
  useEffect(() => {
    if (!takesKeys) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => onKeyRef.current(event);
    // Before undo and the like, which wait for the last steps with the arrow keys.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [takesKeys]);

  const everything = () => [
    ...annotations.filter((item) => !isRemoved(item)).map((item) => item.id),
    ...items.map((item) => item.id),
  ];
  const everythingRef = useRef(everything);
  everythingRef.current = everything;
  const seenSelectAll = useRef(selectAll);
  useEffect(() => {
    if (selectAll === seenSelectAll.current) return;
    seenSelectAll.current = selectAll;
    if (selectAll) onSelect(everythingRef.current());
  }, [onSelect, selectAll]);

  const pointerDownOnItem = (event: PointerEvent<HTMLDivElement>, point: Point) => {
    const id =
      hitTest(annotations, pageNumber, point, tolerance)?.id ??
      itemAt(items, point, tolerance)?.id ??
      null;
    const adding = event.shiftKey || event.ctrlKey || event.metaKey;
    if (id && adding) {
      onSelect(
        selectedHere.includes(id)
          ? selectedHere.filter((other) => other !== id)
          : [...selectedHere, id],
      );
      return;
    }
    if (id) {
      if (!selectedHere.includes(id)) onSelect([id]);
      const ids = selectedHere.includes(id) ? selectedHere : [id];
      selectionRef.current = ids;
      drag.current = { mode: "move", start: point, moved: false, id };
    } else {
      const keep = adding ? selectedHere : [];
      onSelect(keep);
      drag.current = { mode: "marquee", start: point, keep };
    }
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || editing || readOnly) return;
    endNudge();
    if (settling.current) return;
    const wasOpening = opening.current;
    opening.current = null;
    const point = toPdf(event);

    const grip = (event.target as Element).closest<SVGElement>("[data-handle]");
    if (grip && single) {
      const handle = resizeHandles(single)[Number(grip.dataset.handle)];
      drag.current = { mode: "resize", handle, moved: false };
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }

    if (tool === "select") {
      // The browser would start to drag or select what is under the page.
      event.preventDefault();
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      pointerDownOnItem(event, point);
      return;
    }

    const base = { id: createAnnotationId(), page: pageNumber, color: style.color };
    switch (tool) {
      case "pen":
        drag.current = { mode: "draw" };
        setDraft({ ...base, kind: "ink", width: style.width, strokes: [[...point]] });
        event.currentTarget.setPointerCapture(event.pointerId);
        break;
      case "eraser":
        drag.current = { mode: "erase", last: point };
        event.currentTarget.setPointerCapture(event.pointerId);
        setEraserAt(point);
        erase(point, point);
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
          if (run === wasOpening) opening.current = run;
          else void openRun(run, { id: base.id, page: base.page }, point);
        }
        break;
      }
      default:
        break;
    }
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (tool === "eraser") setEraserAt(toPdf(event));
    if (!current) {
      if (tool === "editText" && textRuns) {
        const run = runAt(toPdf(event)) ?? null;
        if (run !== hoverRun) setHoverRun(run);
      } else if (selects && !change) {
        const over = toPdf(event);
        const hit =
          hitTest(annotations, pageNumber, over, tolerance) ?? itemAt(items, over, tolerance);
        if ((hit?.id ?? null) !== hoverId) setHoverId(hit?.id ?? null);
      }
      return;
    }
    const point = toPdf(event);
    if (current.mode === "erase") {
      erase(current.last, point);
      current.last = point;
      return;
    }
    if (current.mode === "resize") {
      current.moved = true;
      const { handle } = current;
      beginChange({
        ids: selectionRef.current.slice(0, 1),
        apply: (item) => resizeAnnotation(item, handle, point),
      });
      return;
    }
    if (current.mode === "move") {
      const dx = point[0] - current.start[0];
      const dy = point[1] - current.start[1];
      if (!current.moved && Math.hypot(dx, dy) * scale < 3) return;
      current.moved = true;
      beginChange({
        ids: selectionRef.current,
        apply: (item) => translateAnnotation(item, dx, dy),
      });
      return;
    }
    if (current.mode === "marquee") {
      const box = normalizeBox(...current.start, ...point);
      if (!marquee && Math.hypot(box[2] - box[0], box[3] - box[1]) * scale < 3) return;
      setMarquee(box);
      const inside = [
        ...annotations.filter((item) => !isRemoved(item) && touches(annotationBounds(item), box)),
        ...items.filter((item) => {
          const [x1, y1, x2, y2] = boxOfItem(item);
          if (item.run) return touches([x1, y1, x2, y2], box);
          // A large picture is not meant when the mouse only passes its edge.
          return insideBox([(x1 + x2) / 2, (y1 + y2) / 2], box);
        }),
      ].map((item) => item.id);
      const next = [...new Set([...current.keep, ...inside])];
      if (next.join() !== selectedHere.join()) onSelect(next);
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
    if (current?.mode === "erase") {
      if (erased.size > 0) onErase(erased);
      setErased(NOTHING_ERASED);
      return;
    }
    setMarquee(null);
    if (current?.mode === "move" || current?.mode === "resize") {
      if (current.moved) keepChange();
      // A click on one of several selected items chooses that one.
      else if (current.mode === "move" && selectedHere.length > 1) onSelect([current.id]);
      return;
    }
    if (!current || !draft) {
      setDraft(null);
      return;
    }
    const finished: Annotation =
      draft.kind === "ink"
        ? { ...draft, strokes: draft.strokes.map((stroke) => simplifyStroke(stroke)) }
        : draft;
    if (isMeaningful(finished)) onAdd(finished);
    setDraft(null);
  };

  const onDoubleClick = (event: { clientX: number; clientY: number }) => {
    if (readOnly || tool !== "select") return;
    const point = toPdf(event);
    const hit = hitTest(annotations, pageNumber, point, tolerance);
    if (!hit && !settling.current) {
      const item = itemAt(items, point, tolerance);
      if (item?.run) void openRun(item.run, { id: item.id, page: pageNumber }, point);
      return;
    }
    if (hit && (hit.kind === "text" || hit.kind === "note" || hit.kind === "textEdit")) {
      startEditing(hit, false);
    } else if (hit?.kind === "equation") {
      onOpen?.(hit);
    }
  };

  /** The items with those that are just being changed, where they are now. */
  const current = useMemo(() => {
    const list = withChanges(annotations, [...lifted.items, ...lifted.attached]);
    if (!change) return list;
    const ids = withCarried(list, change.ids);
    return list.map((item) => {
      if (!ids.has(item.id)) return item;
      const next = change.apply(item);
      return next.kind === "text" ? withTextWidth(next) : next;
    });
  }, [annotations, change, lifted]);

  const shown = useMemo(() => {
    const editedId = editing && editing.annotation.kind !== "note" ? editing.annotation.id : null;
    const list = current.flatMap((annotation) => {
      // The cover over old text stays while its new text is typed, wherever that stands.
      if (annotation.id === editedId) {
        return annotation.kind === "textEdit" ? [{ ...annotation, text: "" }] : [];
      }
      const left = erased.has(annotation.id) ? erased.get(annotation.id) : annotation;
      return left ? [left] : [];
    });
    if (draft) list.push(draft);
    if (editing?.isNew && editing.annotation.kind === "textEdit") {
      list.push({ ...editing.annotation, text: "" });
    }
    // The same order as in the saved page: pictures and formulas, then the rest. What covers old
    // text and pictures is drawn before all of them.
    const layer = (item: Annotation) =>
      item.kind === "image" || item.kind === "equation" ? 1 : item.kind === "textEdit" ? 0 : 2;
    return { covers: list, items: [...list].sort((a, b) => layer(a) - layer(b)) };
  }, [current, draft, editing, erased]);

  /** The selected items where they are now; for those of the page itself, their stand-ins. */
  const selection = useMemo(() => {
    if (readOnly || editing || !selects) return [];
    return selectedHere.flatMap((id): Annotation[] => {
      const item = current.find((other) => other.id === id);
      if (item) return isRemoved(item) ? [] : [item];
      const standIn = items.find((other) => other.id === id)?.standIn;
      if (!standIn) return [];
      return [change?.ids.includes(id) ? change.apply(standIn) : standIn];
    });
  }, [change, current, editing, items, readOnly, selectedHere, selects]);
  const single = selection.length === 1 ? selection[0] : null;
  const hovered =
    !change && !marquee && hoverId && !selectedHere.includes(hoverId)
      ? items.find((item) => item.id === hoverId)
      : undefined;

  // The toolbar shows the look of a selected line of the page, and can change it.
  const selectedRun =
    single && items.find((item) => item.id === single.id)?.run
      ? (single as TextEditAnnotation)
      : null;
  const selectedRunRef = useRef(selectedRun);
  selectedRunRef.current = selectedRun;
  const liftRef = useRef(lift);
  liftRef.current = lift;
  useEffect(() => {
    const run = selectedRunRef.current;
    if (!styleChange || !run || settling.current || changeRef.current) return;
    settling.current = true;
    void Promise.resolve(liftRef.current([run.id]))
      .then((taken) => {
        const changed = taken.items.map((item) => {
          if (item.kind !== "textEdit") return item;
          const text = styleChange.textCase
            ? applyTextCase(item.text, styleChange.textCase)
            : item.text + (styleChange.insert ?? "");
          return withTextWidth({ ...item, ...textChanges(item, styleChange.change), text });
        });
        if (changed.length > 0) onCommit([...changed, ...taken.attached]);
      })
      .catch((error: unknown) => logError("The look of a line could not be changed:", error))
      .finally(() => {
        settling.current = false;
      });
  }, [onCommit, styleChange]);

  const styled = liveEditing ?? selectedRun;
  const editingStyleKey =
    styled && styled.kind !== "note" ? JSON.stringify(styleFromText(styled)) : "";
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

  /** What hides the old text or picture of an item. */
  const renderCover = (annotation: Annotation): ReactNode => {
    const cover = pageCover(annotation);
    if (!cover) return null;
    const { background, image, parts } = cover;
    const [x1, y1, x2, y2] = cover.box;
    const place = { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
    if (!image) return <rect key={annotation.id} {...place} fill={background} />;
    const clip = parts && `cover-${annotation.id}`;
    // Shapes are drawn in PDF space (y up), so flip the picture back upright.
    return (
      <g key={annotation.id} clipPath={clip && `url(#${clip})`}>
        {clip && (
          <clipPath id={clip}>
            {parts.map(([left, bottom, right, top], index) => (
              <rect key={index} x={left} y={bottom} width={right - left} height={top - bottom} />
            ))}
          </clipPath>
        )}
        <image
          href={image}
          {...place}
          preserveAspectRatio="none"
          transform={`translate(0 ${y1 + y2}) scale(1 -1)`}
        />
      </g>
    );
  };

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
      case "image": {
        if (!annotation.src) return null;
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

  const outline = (box: Box, className: string, key?: string) => {
    const rect = boxToView(box);
    return (
      <rect
        key={key}
        className={className}
        x={rect.left}
        y={rect.top}
        width={rect.width}
        height={rect.height}
      />
    );
  };

  /** Puts the typing field so that its text stands exactly where it will on the page. */
  const inPlace = (annotation: TextEditAnnotation, format: TextFormat): CSSProperties => {
    if (rotation % 360 !== 0) return {};
    const [x, y] = toView([annotation.x, annotation.baseline]);
    const stretch = fitScale(
      annotation.fitWidth,
      measureText(annotation.originalText ?? annotation.text, annotation.fontSize, format),
    );
    const edge = 1;
    const padding = 3;
    return {
      left: x - (edge + padding) * stretch,
      top: y - edge - baselineDepth(annotation.fontSize, format) * scale,
      transform: stretch !== 1 ? `scaleX(${stretch})` : undefined,
      transformOrigin: "0 0",
    };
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
      // Over the page's own text the field is see-through: the cover below it hides the old letters.
      background: annotation.kind === "text" ? (format.background ?? undefined) : undefined,
      ...(annotation.kind === "textEdit" ? inPlace(annotation, format) : {}),
    };
  };

  const onEditorKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Ctrl/Cmd+F opens search from anywhere, even while typing.
    // Ctrl/Cmd+S saves the document, with this text.
    if ((event.metaKey || event.ctrlKey) && ["f", "s"].includes(event.key.toLowerCase())) return;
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

  const selectionBox =
    selection.length > 0 ? boxToView(unionBoxes(selection.map(annotationBounds))) : null;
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
  const passThrough = readOnly || MARKUP_TOOLS.has(tool);
  const notes = shown.items.filter(
    (annotation): annotation is NoteAnnotation => annotation.kind === "note",
  );
  if (editing?.isNew && editing.annotation.kind === "note") notes.push(editing.annotation);

  return (
    <div
      ref={layerRef}
      data-over-item={selects && hoverId ? "" : undefined}
      className={`annotation-layer${readOnly ? "" : ` tool-${tool}`}${passThrough ? " is-passthrough" : ""}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={() => {
        setEraserAt(null);
        setHoverId(null);
      }}
      onDoubleClick={onDoubleClick}
    >
      <svg className="annotation-svg" width={viewport.width} height={viewport.height}>
        <g transform={`matrix(${viewport.transform.join(" ")})`}>
          {shown.covers.map(renderCover)}
          {shown.items.map(renderShape)}
        </g>
        {shown.items.map(renderText)}
        {hovered && outline(boxOfItem(hovered), "ann-hover")}
        {marquee && outline(marquee, "ann-marquee")}
        {hoverRun && !editing && outline(hoverRun.box, "ann-hover")}
        {tool === "eraser" && !readOnly && eraserAt && (
          <circle
            className="ann-eraser"
            cx={toView(eraserAt)[0]}
            cy={toView(eraserAt)[1]}
            r={eraserRadius * scale}
          />
        )}
        {selection.map((item) => outline(annotationBounds(item), "ann-selection", item.id))}
        {single &&
          !marquee &&
          resizeHandles(single).map((handle, index) => {
            const [x, y] = handlePoint(single, handle);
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

      {selectionBox && !change && !marquee && (
        <button
          className="ann-remove"
          aria-label={selection.length > 1 ? `Remove ${selection.length} items` : "Remove"}
          data-shortcut="Delete"
          style={{
            left: Math.min(viewport.width - 26, selectionBox.left + selectionBox.width + 8),
            top: Math.max(2, selectionBox.top - 28),
          }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={removeSelected}
        >
          <X size={14} />
        </button>
      )}

      {single &&
        selectionBox &&
        !change &&
        !marquee &&
        (() => {
          // A picture added or moved: written into the page, which reads it. One the page has:
          // read now, also when it is too small or one of too many to be read by itself.
          const added = isAddedPicture(single) && canWriteIn(single, annotations);
          const own = items.find((item) => item.id === single.id)?.object;
          const ownPicture =
            picturesOn && own && own.pictures.length > 0 && page.rotate % 360 === 0;
          if (!(added && onReadPicture) && !ownPicture) return null;
          const busy = readingPicture === single.id;
          const read = () => {
            if (added) {
              onReadPicture?.(single.id);
              return;
            }
            setReadingPicture(single.id);
            readPictureAt(page, own!.box)
              .catch((error: unknown) => logError("The picture could not be read:", error))
              .finally(() => setReadingPicture(null));
          };
          return (
            <button
              className="ann-read-text"
              aria-label={
                busy ? "Reading the text in this picture…" : "Read the text in this picture"
              }
              aria-busy={busy}
              disabled={busy}
              style={{
                left: Math.max(2, Math.min(viewport.width - 30, selectionBox.left)),
                top: Math.min(viewport.height - 30, selectionBox.top + selectionBox.height + 8),
              }}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={read}
            >
              <ScanText size={15} />
            </button>
          );
        })()}

      {reading && needsText && (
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
            className={`ann-note${selectedIds.includes(note.id) ? " is-selected" : ""}`}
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
          .filter((note) => note.id === hoverNoteId || note.id === single?.id)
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
            if (next?.closest(".edit-toolbar .text-format, .google-fonts")) return;
            // So does the dropper, though the window loses the focus to it.
            if (isPickingColor()) return;
            commitEditing();
          }}
        />
      )}
    </div>
  );
}
