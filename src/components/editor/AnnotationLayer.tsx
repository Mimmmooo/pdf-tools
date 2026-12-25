import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from "react";
import { loadPageObjects, loadPictureRuns, loadTextRuns, untilVisible } from "./textRuns";
import type { TextRun } from "./textRuns";
import { NO_LAYERS, layersOf } from "../../lib/underPictures";
import type { Layers } from "../../lib/underPictures";
import {
  cutRun,
  linesOfParts,
  sameSizeLines,
  partsBetween,
  passageLayout,
  wordAt,
  wordsOfLetters,
} from "./textParts";
import type { Cut, LinePart, RunWord } from "./textParts";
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
  editLines,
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
  scalePicture,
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
  ImageAnnotation,
  NoteAnnotation,
  PlacedLine,
  Point,
  ResizeHandle,
  TextAnnotation,
  TextEditAnnotation,
  TextFormat,
} from "../../lib/annotations";
import { Check, Minus, Plus, ScanText, X } from "lucide-react";
import { editedPicture } from "../../lib/pictures/editPicture";
import type { PictureEdit } from "../../lib/pictures/editPicture";
import { cropPart, draggedCrop } from "./pictureTools";
import type { PictureAction, PictureRequest, SelectedPicture } from "./pictureTools";
import { canWriteIn, isAddedPicture } from "../../lib/pictureInPage";
import { onPictureTextChange, readPictureAt } from "../../lib/ocr/pictureText";
import { usePreferencesStore } from "../../store/preferencesStore";
import { viewerCovered } from "../../lib/viewerCovered";
import {
  baselineDepth,
  editStretch,
  measureText,
  measuredLayout,
  reflowMeasured,
  textWidth,
  withTextWidth,
} from "../../lib/measureText";
import { eraseItem, isErasablePicture, touchesBox } from "../../lib/eraser";
import type { EraserMode } from "../../lib/eraser";
import { erasePicture } from "../../lib/pictures/erasePicture";
import { onFinishTyping } from "../../lib/pendingTyping";
import { coverForLine, coverForLines, coversFor, lettersOfLines } from "../../lib/pageBackground";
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
  /** Items changed by the eraser, as one step; null for those it erased altogether. */
  onErase: (changed: ReadonlyMap<string, Annotation | null>) => void;
  /** Whether a picture of the page at `box` is one the user added and placed there. */
  isPlacedPicture?: (page: number, box: Box) => boolean;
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
  /** The latest request from the ribbon for the selected picture. */
  pictureRequest?: PictureRequest | null;
  /** Reports the picture selected on this page, or null, for the ribbon. */
  onPictureSelection?: (page: number, picture: SelectedPicture | null) => void;
}

interface Editing {
  annotation: TextAnnotation | TextEditAnnotation | NoteAnnotation;
  isNew: boolean;
  value: string;
  /** Replaced text that this text takes in, and that goes when it is saved. */
  folded?: string[];
  /** What was in the field when it opened. */
  start: string;
  /** How to keep what comes after the chosen words as the page has it, when it need not move. */
  narrower?: Narrower;
}

/**
 * The rest of a line, or of a paragraph, that came along with chosen words, as it was in the
 * field. `alone` replaces only the chosen words: it is used when the rest can stay where it is.
 */
type Narrower =
  | {
      kind: "line";
      rest: string;
      alone: TextEditAnnotation | null;
      /** How wide the new words may be drawn, in points, for the rest to stay where it is. */
      room: [number, number];
      /** The rest as a picture of its letters, to move with the new words. */
      tail: TextEditAnnotation["tail"] | null;
    }
  | {
      kind: "passage";
      rest: string;
      /** How many lines the rest takes. */
      lines: number;
      alone: TextEditAnnotation;
    };

/** What the field shows for replaced text: a flowing passage as typed, and the rest it moves. */
function fieldOf(annotation: TextEditAnnotation): string {
  const { flow, tail, text } = annotation;
  if (flow !== undefined) return flow;
  return tail ? [text, tail.text].filter(Boolean).join(" ") : text;
}

/**
 * The word of replaced text at `point`, as where it stands in the field: so clicking a word of
 * text changed before chooses that word again, not all of it. Null when no word is there.
 */
function wordInField(annotation: TextEditAnnotation, point: Point): [number, number] | null {
  const field = fieldOf(annotation);
  const format = textFormat(annotation);
  const stretch = editStretch(annotation);
  const widthOf = (text: string) => measureText(text, annotation.fontSize, format) * stretch;
  const lines = measuredLayout(annotation);
  if (!lines.length) return null;
  // The line nearest the point, by its baseline a little below the middle of its letters.
  const middle = (line: PlacedLine) => line.baseline + annotation.fontSize * 0.3;
  const index = lines.reduce(
    (best, line, at) =>
      Math.abs(middle(line) - point[1]) < Math.abs(middle(lines[best]) - point[1]) ? at : best,
    0,
  );
  // Where each line is in the field: they come in order.
  let from = 0;
  let lineAt = -1;
  for (const [at, line] of lines.entries()) {
    const found = field.indexOf(line.text, from);
    if (found < 0) return null;
    if (at === index) lineAt = found;
    from = found + line.text.length;
  }
  const line = lines[index];
  const words = [...line.text.matchAll(/\S+/g)];
  // The words with where each ends, spaces counting as wide as the line spreads them.
  let chosen = words.at(-1);
  for (const word of words) {
    const end = line.x + widthOf(line.text.slice(0, word.index + word[0].length));
    const spread = line.spread * (line.text.slice(0, word.index).split(" ").length - 1);
    if (point[0] <= end + spread + widthOf(" ") / 2) {
      chosen = word;
      break;
    }
  }
  const tail = annotation.tail;
  if (tail && annotation.flow === undefined && !annotation.lineGap) {
    // The rest of the line after the new text: its words share its width by their letters.
    const drawn = widthOf(annotation.text);
    const tailX = annotation.x + drawn + (drawn ? tail.gap : 0);
    if (point[0] >= tailX - tail.gap / 2 && tail.text.trim()) {
      const tailAt = field.length - tail.text.length;
      const share = (point[0] - tailX) / Math.max(tail.width, 1);
      const reach = Math.min(Math.max(share, 0), 1) * tail.text.length;
      const tailWords = [...tail.text.matchAll(/\S+/g)];
      const word =
        tailWords.find((each) => reach <= each.index + each[0].length) ?? tailWords.at(-1)!;
      return [tailAt + word.index, tailAt + word.index + word[0].length];
    }
  }
  if (!chosen || lineAt < 0) return null;
  return [lineAt + chosen.index, lineAt + chosen.index + chosen[0].length];
}

/** What hides the old text of replaced text. */
const coverOf = (edit: TextEditAnnotation) => ({
  cover: edit.cover,
  background: edit.background,
  pageColor: edit.pageColor,
  coverImage: edit.coverImage,
  coverParts: edit.coverParts,
  savedCover: edit.savedCover,
  inPicture: edit.inPicture,
});

/** The look the user gave replaced text, on other replaced text. */
function withLookOf(target: TextEditAnnotation, from: TextEditAnnotation): TextEditAnnotation {
  const filled = from.background !== undefined && from.background !== from.pageColor;
  return {
    ...target,
    color: from.color,
    fontSize: from.fontSize,
    font: from.font,
    fontFace: from.fontFace,
    fallbackFace: from.fallbackFace,
    bold: from.bold,
    italic: from.italic,
    underline: from.underline,
    strike: from.strike,
    letterSpacing: from.letterSpacing,
    ...(filled && { background: from.background }),
  };
}

/**
 * Replaced text once typing ends with `value` in the field: a flowing passage fills its lines
 * again, and what came along unchanged after the chosen words stays as the page has it when it
 * can. Otherwise it moves with them as a picture of its letters, or is typed over like the rest.
 */
function finishTextEdit(
  annotation: TextEditAnnotation,
  value: string,
  narrower: Narrower | undefined,
): TextEditAnnotation {
  if (annotation.flow !== undefined) {
    // Paragraphs as typed, without spaces at their ends.
    const flow = textLines(value)
      .map((line) => line.replace(/[ \t]+$/, ""))
      .join("\n")
      .replace(/\t/g, " ");
    const lines = reflowMeasured(annotation, flow);
    if (narrower?.kind === "passage" && flow.endsWith(narrower.rest)) {
      const before = editLines(annotation);
      const count = narrower.lines;
      // The rest of the paragraph stays where it is when the chosen lines took as many lines.
      if (
        lines.length === before.length &&
        lines.slice(-count).join("\n") === before.slice(-count).join("\n")
      ) {
        const head = flow.slice(0, flow.length - narrower.rest.length).replace(/ $/, "");
        return withTextWidth({
          ...withLookOf(narrower.alone, annotation),
          flow: head,
          text: lines.slice(0, -count).join("\n"),
        });
      }
    }
    return withTextWidth({ ...annotation, flow, text: lines.join("\n") });
  }
  if (annotation.lineGap) {
    // A passage whose lines stand each in their own place keeps its lines.
    return withTextWidth({ ...annotation, text: textLines(value).join("\n") });
  }
  const text = value.replace(/\s*\n\s*/g, " ");
  const rest = narrower?.kind === "line" ? narrower.rest : (annotation.tail?.text ?? "");
  const restAt = text.length - rest.length;
  if (rest && text.endsWith(rest) && (restAt === 0 || /\s$/.test(text.slice(0, restAt)))) {
    const chosen = text.slice(0, restAt).trim();
    const line = narrower?.kind === "line" ? narrower : null;
    const alone = line?.alone && withLookOf(line.alone, annotation);
    if (alone && line && chosen) {
      const width = measureText(chosen, alone.fontSize, textFormat(alone)) * editStretch(alone);
      // Hardly wider or narrower than the old words: the rest of the line stays as it is.
      if (width >= line.room[0] && width <= line.room[1]) {
        return withTextWidth({ ...alone, text: chosen });
      }
    }
    const tail = line ? line.tail : annotation.tail;
    if (tail) {
      // The rest of the line moves along, as it looks: right after the new words.
      return withTextWidth({ ...annotation, text: chosen, tail });
    }
  }
  return withTextWidth({ ...annotation, text, tail: undefined });
}

/** A word of a line of the page; -1 when its words are not known. */
interface Spot {
  run: TextRun;
  word: number;
}

type Drag =
  | { mode: "move"; start: Point; moved: boolean; /** Selected alone by a click. */ id: string }
  | { mode: "resize"; handle: ResizeHandle; moved: boolean }
  | { mode: "marquee"; start: Point; keep: string[] }
  | { mode: "draw" }
  | { mode: "erase"; last: Point }
  /** The frame of a crop, by a handle or as a whole. */
  | { mode: "crop"; handle: ResizeHandle | null; start: Point; from: Box }
  | {
      mode: "words";
      start: Point;
      anchor: Spot;
      focus: Spot;
      moved: boolean;
      base: { id: string; page: number };
      /** Pressed beside the line rather than on it: only a drag chooses words then. */
      beside: boolean;
    };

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
/** One step of the size buttons of a picture: a tenth larger, or as much smaller. */
const SIZE_STEP = 1.1;

const touches = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

const NOTHING_ERASED: ReadonlyMap<string, Annotation | null> = new Map();

/** The eraser's way over added pictures, and the pictures it went over. */
interface EraserWay {
  path: number[];
  ids: ReadonlySet<string>;
}

const insideBox = ([x, y]: Point, box: Box) =>
  x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3];

interface ViewBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * The frame of a crop on a picture: what will be cut away is shaded, the part kept has lines at
 * its thirds and handles to drag its sides.
 */
function CropFrame({
  picture,
  kept,
  handles,
}: {
  picture: ViewBox;
  kept: ViewBox;
  handles: Array<{ at: Point; cursor: string } | null>;
}) {
  const outline = ({ left, top, width, height }: ViewBox) =>
    `M${left} ${top}h${width}v${height}h${-width}Z`;
  const { left, top, width, height } = kept;
  return (
    <g className="ann-crop">
      <path className="ann-crop-shade" fillRule="evenodd" d={outline(picture) + outline(kept)} />
      {[1, 2].map((third) => (
        <g key={third} className="ann-crop-grid">
          <line
            x1={left + (width * third) / 3}
            y1={top}
            x2={left + (width * third) / 3}
            y2={top + height}
          />
          <line
            x1={left}
            y1={top + (height * third) / 3}
            x2={left + width}
            y2={top + (height * third) / 3}
          />
        </g>
      ))}
      <rect className="ann-crop-frame" x={left} y={top} width={width} height={height} />
      {handles.map((handle, index) => {
        if (!handle) return null;
        const [x, y] = handle.at;
        return (
          <g
            key={index}
            className="ann-handle ann-crop-handle"
            data-crop={index}
            style={{ cursor: handle.cursor }}
          >
            <circle cx={x} cy={y} r={11} className="ann-handle-area" />
            <rect x={x - 5} y={y - 5} width={10} height={10} rx={1.5} />
          </g>
        );
      })}
    </g>
  );
}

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
  isPlacedPicture,
  onOpen,
  onReadPicture,
  registerViewport,
  styleChange = null,
  onEditingStyle,
  onFormatShortcut,
  readOnly = false,
  actualTexts,
  pictureRequest = null,
  onPictureSelection,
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
  /** The order the page paints its text and pictures in. */
  const [layers, setLayers] = useState<Layers>(NO_LAYERS);
  /** Items of the page that cannot be seen, so they cannot be selected. */
  const [unseen, setUnseen] = useState<ReadonlySet<string>>(new Set());
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [marquee, setMarquee] = useState<Box | null>(null);
  const [change, setChange] = useState<Change | null>(null);
  /** Items taken off the page for `change`, in their old place. */
  const [lifted, setLifted] = useState<Lifted>(NOTHING_LIFTED);
  const [reading, setReading] = useState<"reading" | "failed" | null>(null);
  const [hoverRun, setHoverRun] = useState<TextRun | null>(null);
  /** The word under the mouse, when the words of its line are known. */
  const [hoverWord, setHoverWord] = useState<Box | null>(null);
  /** Words being chosen by dragging over them. */
  const [choice, setChoice] = useState<LinePart[] | null>(null);
  /** Added items as the eraser leaves them, until the mouse button is released. */
  const [erased, setErased] = useState<ReadonlyMap<string, Annotation | null>>(NOTHING_ERASED);
  /**
   * The eraser's way over added pictures, as a flat list x0, y0, x1, y1…, and the pictures it
   * went over: until the mouse button is released they are shown with that way taken out, then
   * their pixels are erased.
   */
  const [cut, setCut] = useState<EraserWay | null>(null);
  const cutRef = useRef<EraserWay | null>(null);
  /** Pictures are being erased after the mouse button was released. */
  const erasing = useRef(false);
  const cutMask = `ann-cut-${useId().replace(/[^\w-]/g, "")}`;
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
    setLayers(NO_LAYERS);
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
  /** The selected picture's crop frame while it is shown: the part kept, on the page. */
  const [crop, setCrop] = useState<{ id: string; box: Box } | null>(null);
  /** The pixels of the selected picture are being changed. */
  const [changingPicture, setChangingPicture] = useState(false);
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
  /** The eraser takes away pixels of pictures the user placed in the page, so it needs those. */
  const erases = !readOnly && tool === "eraser";
  const layered = selects || (!readOnly && tool === "editText");
  useEffect(() => {
    if (!layered) return;
    let cancelled = false;
    void layersOf(page).then((found) => !cancelled && setLayers(found));
    return () => {
      cancelled = true;
    };
  }, [layered, page]);
  useEffect(() => {
    if (!selects && !erases) return;
    let cancelled = false;
    loadPageObjects(page)
      .then((found) => !cancelled && setObjects(found))
      .catch((error: unknown) => logError("The pictures of a page could not be found:", error));

    return () => {
      cancelled = true;
    };
  }, [erases, page, selects]);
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
    () =>
      selects
        ? pageItems(pageNumber, textRuns ?? [], objects)
        : // Only the pictures: the eraser leaves the page's text as it is.
          erases
          ? pageItems(pageNumber, [], objects)
          : [],
    [erases, objects, pageNumber, selects, textRuns],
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
  useEffect(() => {
    setHoverRun(null);
    setHoverWord(null);
    setChoice(null);
  }, [tool]);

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

  const startEditing = (
    annotation: Editing["annotation"],
    isNew: boolean,
    folded?: string[],
    narrower?: Narrower,
  ) => {
    onSelect(isNew ? [] : [annotation.id]);
    const value = annotation.kind === "textEdit" ? fieldOf(annotation) : annotation.text;
    if (!isNew && annotation.kind === "textEdit" && annotation.tail && annotation.text) {
      // The words typed before are chosen; the rest of the line after them stays as it is.
      chooseOnFocus.current = [0, annotation.text.length];
    }
    setEditing({
      annotation,
      isNew,
      value,
      start: value,
      ...(folded?.length && { folded }),
      ...(narrower && { narrower }),
    });
  };
  /** What the next field that opens has chosen, so typing replaces it. */
  const chooseOnFocus = useRef<[number, number] | null>(null);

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
      const original = current.annotation as TextEditAnnotation;
      const restyled =
        JSON.stringify(textFormat(annotation)) !== JSON.stringify(textFormat(original)) ||
        annotation.color !== original.color ||
        annotation.fontSize !== original.fontSize;
      const same = (a: string, b: string) =>
        a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();
      if (isNew && same(value, current.start) && !restyled) return;
      const next = finishTextEdit(annotation as TextEditAnnotation, value, current.narrower);
      if (isNew) {
        // Replaced words it takes in go in the same step.
        if (current.folded) onCommit([next], current.folded);
        else onAdd(next);
        onSelect(next.text.trim() || next.tail ? [next.id] : []);
      } else if (fieldOf(next) !== fieldOf(annotation as TextEditAnnotation)) onChange(next);
    }
  };

  const commitRef = useRef(commitEditing);
  commitRef.current = commitEditing;
  /**
   * Whether a press on this page while replaced text is being typed both finishes that text and
   * starts choosing other words: not over the text being typed or what it replaces.
   */
  const choosesAfter = useRef<(event: globalThis.PointerEvent) => boolean>(() => false);
  choosesAfter.current = (event) => {
    if (tool !== "editText" || editing?.annotation.kind !== "textEdit") return false;
    const point = toPdf(event);
    const near = ([x1, y1, x2, y2]: Box): Box => [x1 - 2, y1 - 2, x2 + 2, y2 + 2];
    const { annotation } = editing;
    return (
      !insideBox(point, near(annotationBounds(annotation))) &&
      !insideBox(point, near(annotation.cover))
    );
  };
  /** The press that finished the text being typed goes on to choose words. */
  const choosingAfter = useRef(false);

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
      const layer = target?.closest(".annotation-layer");
      const goesOn = layer === layerRef.current && choosesAfter.current(event);
      commitRef.current();
      if (goesOn) choosingAfter.current = true;
      else if (layer) event.stopPropagation();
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
  const isReplaced = (run: TextRun) => isRunReplaced(run, annotations, wordsOf(run));

  /** The original line of text at a point, unless it has been replaced already there. */
  const runAt = (point: Point, runs = editableRuns) =>
    runs
      ? lastWhere(
          runs,
          (run) =>
            insideBox(point, run.box) &&
            // Not where a picture painted over the line hides it; what was read from the picture
            // is the picture's own.
            (run.read || !layers.hidden([point[0] - 1, run.box[1], point[0] + 1, run.box[3]])) &&
            !hiddenRuns.current.has(run) &&
            !isReplaced(run) &&
            !annotations.some((item) => item.kind === "textEdit" && insideBox(point, item.cover)),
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

  /** The words of the lines and where they stand, once the page's letters were looked at. */
  const runWords = useRef(new WeakMap<TextRun, RunWord[] | null>());
  const findingWords = useRef<Promise<void> | null>(null);
  const [, setWordsFound] = useState(0);
  const wordsOf = (run: TextRun): RunWord[] | null =>
    run.words ?? runWords.current.get(run) ?? null;
  /** Which word of a line is at `x`, by the widths of its words, when the page cannot tell. */
  const guessWordAt = (run: TextRun, x: number): number => {
    const words = run.text.trim().split(/\s+/);
    if (words.length < 2) return 0;
    const edit = editOfRun(run, null, { id: "", page: pageNumber });
    const measure = (text: string) => measureText(text, run.fontSize, textFormat(edit));
    const space = measure(" ");
    const widths = words.map(measure);
    const natural = widths.reduce((sum, width) => sum + width, 0) + space * (words.length - 1);
    const along = ((x - run.x) / Math.max(1e-6, run.width)) * natural;
    let end = 0;
    for (const [index, width] of widths.entries()) {
      end += width + space / 2;
      if (along < end) return index;
      end += space / 2;
    }
    return words.length - 1;
  };
  useEffect(() => {
    if (tool !== "editText" || !editableRuns) return;
    const runs = editableRuns;
    const missing = runs.filter((run) => !run.words && !run.read && !runWords.current.has(run));
    if (missing.length === 0) return;
    let cancelled = false;
    findingWords.current = lettersOfLines(page, runs)
      .then((letters) => {
        for (const run of missing) {
          runWords.current.set(run, wordsOfLetters(run.text, letters.get(run) ?? [], run.fontSize));
        }
      })
      .catch((error: unknown) => {
        // Without them, a click takes the whole line, as it always did.
        for (const run of missing) runWords.current.set(run, null);
        logError("The words of the page could not be placed:", error);
      })
      .finally(() => !cancelled && setWordsFound((count) => count + 1));
    return () => {
      cancelled = true;
    };
  }, [editableRuns, page, tool]);

  /** Lines whose words can be chosen. */
  const choosable = (editableRuns ?? []).filter(
    (run) => !hiddenRuns.current.has(run) && !isReplaced(run),
  );
  const spotAt = (run: TextRun, point: Point): Spot => {
    const words = wordsOf(run);
    return { run, word: words ? wordAt(words, point[0]) : -1 };
  };
  /** Where chosen words of a line stand. */
  const boxOfPart = ({ run, from, to }: LinePart): Box => {
    const words = wordsOf(run);
    if (!words || !words[from] || !words[to]) return run.box;
    const pad = Math.max(1, run.x - run.box[0]);
    return [words[from].x - pad, run.box[1], words[to].end + pad, run.box[3]];
  };
  /** The line nearest to a point, for a drag that passes between lines. */
  const lineNear = ([x, y]: Point): TextRun | undefined => {
    let best: TextRun | undefined;
    let distance = Infinity;
    for (const run of choosable) {
      const [x1, y1, x2, y2] = run.box;
      const away = Math.hypot(Math.max(x1 - x, 0, x - x2), Math.max(y1 - y, 0, y - y2));
      if (away < distance) {
        best = run;
        distance = away;
      }
    }
    return best;
  };

  /** The words between where a drag started and where it is now. */
  const chosenBetween = ({ anchor, focus }: { anchor: Spot; focus: Spot }) =>
    partsBetween(anchor, focus, choosable, (line) => wordsOf(line)?.length ?? 0);

  /** Chosen words being opened; a newer choice takes their place. */
  const openingWords = useRef<object | null>(null);

  /** Open the word clicked, or the words chosen by dragging over them. */
  const openChosen = async (
    { anchor, start, base }: { anchor: Spot; start: Point; base: { id: string; page: number } },
    parts: LinePart[] | null,
  ) => {
    const token = {};
    openingWords.current = token;
    let chosen = parts;
    if (!chosen) {
      // A click: the word under it, once the words of its line are known.
      const { run } = anchor;
      if (!run.words && !run.read && !runWords.current.has(run)) await findingWords.current;
      if (openingWords.current !== token) return;
      const words = wordsOf(run);
      if (!words) {
        // Its words cannot be told apart on the page: the line opens as a whole, with the word
        // that was clicked chosen in it.
        openingWords.current = null;
        return openRun(run, base, start, editableRuns, {
          first: guessWordAt(run, start[0]),
          count: 1,
        });
      }
      const word = wordAt(words, start[0]);
      chosen = [{ run, from: word, to: word }];
    }
    await openParts(chosen, base, start, token);
  };

  /** The lines after chosen lines in their paragraph and column, from the top down. */
  const paragraphAfter = (chosen: readonly LinePart[]): LinePart[] => {
    const lines = linesOfParts(chosen);
    if (lines.length < 2) return [];
    const runsOf = (line: readonly LinePart[]) => line.map(({ run }) => run);
    const endOf = (runs: readonly TextRun[]) => Math.max(...runs.map((run) => run.x + run.width));
    const gap =
      (lines[0][0].run.baseline - lines[lines.length - 1][0].run.baseline) / (lines.length - 1);
    const size = lines[lines.length - 1][0].run.fontSize;
    const left = Math.min(...lines.slice(1).map((line) => line[0].run.x));
    const right = Math.max(...lines.map((line) => endOf(runsOf(line))));
    const taken = new Set(chosen.map(({ run }) => run));
    const found: LinePart[] = [];
    let current = runsOf(lines[lines.length - 1]);
    while (found.length < 200) {
      const { baseline } = current[0];
      const below = choosable.filter(
        (run) =>
          !taken.has(run) &&
          run.box[2] > left &&
          run.box[0] < right &&
          run.baseline < baseline - size * 0.5 &&
          run.baseline > baseline - gap * 1.25,
      );
      if (below.length === 0) break;
      const top = Math.max(...below.map((run) => run.baseline));
      const next = below
        .filter((run) => Math.abs(run.baseline - top) < size * 0.3)
        .sort((a, b) => a.x - b.x);
      if (Math.abs(baseline - top - gap) > gap * 0.2) break;
      if (next.some((run) => Math.abs(run.fontSize - size) > size * 0.15)) break;
      if (next[0].x < left - size || next[0].x > left + size * 3) break;
      // The line before ends its paragraph when the first word of this one would have fit there.
      const words = wordsOf(next[0]);
      const firstWord = words
        ? words[0].end - words[0].x
        : (next[0].text.trim().split(/\s+/)[0]?.length ?? 0) * size * 0.5;
      if (endOf(current) + size * 0.25 + firstWord < right - Math.max(1, size * 0.15)) break;
      for (const run of next) {
        taken.add(run);
        found.push({ run, from: 0, to: Math.max(0, (wordsOf(run)?.length ?? 1) - 1) });
      }
      current = next;
    }
    return found;
  };

  /**
   * Type in place of chosen words of the page: a word, part of a line, or a passage of several
   * lines, as one text. The rest of the last line comes along, and with a passage the rest of
   * its paragraph, so that longer or shorter text moves it instead of running over it; only the
   * chosen words are chosen in the field. When the rest turns out not to move, it stays as the
   * page has it.
   */
  const openParts = async (
    dragged: LinePart[],
    base: { id: string; page: number },
    point: Point,
    token: object,
  ): Promise<void> => {
    const runs = editableRuns;
    if (!runs || dragged.length === 0) return;
    const picked = sameSizeLines(dragged);
    // Centred lines, and lines on the right, flow as a whole: the words before the chosen ones
    // in the first line come along too.
    let chosenParts = picked;
    let leading: LinePart | null = null;
    const pickedLines = linesOfParts(picked);
    if (pickedLines.length > 1 && picked[0].from > 0) {
      const { flowAlign } = passageLayout(
        pickedLines.map((line) => ({
          start: line[0].run.x,
          end: Math.max(...line.map(({ run }) => run.x + run.width)),
          baseline: line[0].run.baseline,
          fontSize: line[0].run.fontSize,
          text: "",
          firstWord: 0,
          gaps: [],
        })),
      ).place;
      if (flowAlign === "center" || flowAlign === "right") {
        leading = { ...picked[0], from: 0, to: picked[0].from - 1 };
        chosenParts = [{ ...picked[0], from: 0 }, ...picked.slice(1)];
      }
    }
    const lastChosen = chosenParts[chosenParts.length - 1];
    const lastWords = wordsOf(lastChosen.run);
    const rest: LinePart | null =
      lastWords && lastChosen.to < lastWords.length - 1
        ? { run: lastChosen.run, from: lastChosen.to + 1, to: lastWords.length - 1 }
        : null;
    const chosenLines = linesOfParts(chosenParts).length;
    const whole = (run: TextRun): LinePart => ({
      run,
      from: 0,
      to: Math.max(0, (wordsOf(run)?.length ?? 1) - 1),
    });
    // In a passage, the rest of the last line is also in the pieces after it in the column.
    const lastRun = lastChosen.run;
    const columnEnd = Math.max(...chosenParts.map(({ run }) => run.x + run.width));
    const besides =
      chosenLines > 1
        ? choosable
            .filter(
              (run) =>
                !chosenParts.some((part) => part.run === run) &&
                Math.abs(run.baseline - lastRun.baseline) < lastRun.fontSize * 0.3 &&
                run.x > lastRun.x &&
                run.box[0] < columnEnd,
            )
            .sort((a, b) => a.x - b.x)
            .map(whole)
        : [];
    const following = paragraphAfter([...chosenParts, ...besides]);
    const parts = [
      ...(rest ? [...chosenParts.slice(0, -1), { ...lastChosen, to: rest.to }] : chosenParts),
      ...besides,
      ...following,
    ];

    // Words replaced before come along with their new text, and that edit goes.
    const folded: string[] = [];
    const edits = annotations.filter(
      (item): item is TextEditAnnotation => item.kind === "textEdit",
    );
    const textOf = ({ run, from, to }: LinePart) => {
      const words = wordsOf(run);
      if (!words) return run.text;
      const kept: string[] = [];
      for (const word of words.slice(from, to + 1)) {
        const middle: Point = [(word.x + word.end) / 2, run.baseline + run.fontSize * 0.2];
        const edit = lastWhere(edits, (item) => insideBox(middle, item.cover));
        if (!edit) kept.push(word.text);
        // A deleted word stays deleted; one moved away stays where it is now.
        else if (
          (edit.flow ?? edit.text).trim() &&
          !folded.includes(edit.id) &&
          touches(annotationBounds(edit), edit.cover)
        ) {
          folded.push(edit.id);
          kept.push(fieldOf(edit));
        }
      }
      return kept.join(" ");
    };
    const originalOf = ({ run, from, to }: LinePart) => {
      const words = wordsOf(run);
      return words
        ? words
            .slice(from, to + 1)
            .map((word) => word.text)
            .join(" ")
        : run.text;
    };
    const join = (texts: string[]) => texts.filter(Boolean).join(" ");
    const texts = chosenParts.map(textOf);
    const foldedChosen = folded.length;
    const restOfRun = rest ? textOf(rest) : "";
    if (rest) texts[texts.length - 1] = join([texts[texts.length - 1], restOfRun]);
    const besideTexts = besides.map(textOf);
    const restText = join([restOfRun, ...besideTexts]);
    texts.push(...besideTexts, ...following.map(textOf));
    /** The rest is as the page has it: no word of it was replaced before. */
    const restAsIs = folded.length === foldedChosen;
    const known = parts.every(({ run }) => wordsOf(run));

    const cuts = new Map<TextRun, Cut>();
    for (const { run, from, to } of parts) {
      const words = wordsOf(run);
      if (words && (from > 0 || to < words.length - 1)) cuts.set(run, cutRun(run, words, from, to));
    }
    if (parts.length === 1 && cuts.size === 0 && folded.length === 0 && !rest) {
      // A whole line opens as it always did.
      openingWords.current = null;
      const count = lastChosen.to - lastChosen.from + 1;
      return openRun(
        parts[0].run,
        base,
        point,
        runs,
        known ? { first: lastChosen.from, count } : undefined,
      );
    }
    const all = runs.flatMap((run) => cuts.get(run)?.pieces ?? [run]);
    const chosenOf = (run: TextRun) => cuts.get(run)?.chosen ?? run;
    const zoom = scale * (window.devicePixelRatio || 1);
    // Words of one line before the rest of it: the rest is hidden on its own too, and its letters
    // taken off the page, so that it can stay or move as it looks.
    const alone =
      chosenParts.length === 1 && rest && restAsIs && lastWords
        ? cutRun(lastChosen.run, lastWords, lastChosen.from, lastChosen.to)
        : null;
    const aloneAll =
      alone && runs.flatMap((run) => (run === lastChosen.run ? alone.pieces : [run]));
    const tailPiece = alone?.pieces[alone.pieces.length - 1];
    const head =
      following.length > 0 && restAsIs
        ? parts.slice(0, chosenParts.length + besides.length).map(({ run }) => chosenOf(run))
        : null;
    const [behind, narrow] = await Promise.all([
      alone && aloneAll && tailPiece
        ? coversFor(page, {
            hide: { lines: [alone.chosen, tailPiece], objects: [] },
            lines: aloneAll,
            hidden: alreadyHidden(aloneAll),
            zoom,
            together: true,
            lift: tailPiece,
          })
            .then(({ lines }) => lines[0] ?? null)
            .catch((error: unknown) => {
              logError("The page behind the text could not be drawn:", error);
              return null;
            })
        : coverForLines(
            page,
            parts.map(({ run }) => chosenOf(run)),
            all,
            alreadyHidden(all),
            zoom,
          ),
      alone && aloneAll
        ? coverForLines(page, [alone.chosen], aloneAll, alreadyHidden(aloneAll), zoom)
        : head
          ? coverForLines(page, head, all, alreadyHidden(all), zoom)
          : Promise.resolve(null),
    ]);
    if (openingWords.current !== token) return;
    openingWords.current = null;
    if (!behind || behind.hidden || behind.partlyHidden) {
      // What lies behind the words cannot be told apart: the whole line opens, as it always did,
      // with the chosen words of it chosen in the field.
      const [first] = chosenParts;
      const count =
        chosenParts.length === 1
          ? first.to - first.from + 1
          : (wordsOf(first.run)?.length ?? 0) - first.from;
      return openRun(
        parts[0].run,
        base,
        point,
        runs,
        known ? { first: first.from, count } : undefined,
      );
    }
    const usable = narrow && !narrow.hidden && !narrow.partlyHidden ? narrow : null;
    const items = parts.map((part, index) => ({
      part,
      run: part.run,
      text: texts[index],
      original: originalOf(part),
      chosen: chosenOf(part.run),
      shown: cuts.get(part.run)?.shown ?? {
        x: part.run.x,
        width: part.run.width,
        box: part.run.box,
      },
    }));
    const lines = linesOfParts(items);
    const starts = lines.map((line) => line[0].shown.x);
    const ends = lines.map((line) => {
      const { shown } = line[line.length - 1];
      return shown.x + shown.width;
    });
    const [lead] = lines[0];
    const edit = editOfRun(
      { ...lead.chosen, ...lead.shown, text: join(lines[0].map((item) => item.original)) },
      behind,
      base,
    );
    const format = textFormat(edit);
    const measure = (text: string) => measureText(text, edit.fontSize, format);
    const lineTexts = lines.map((line) => join(line.map((item) => item.text)));
    const originals = lines.map((line) => join(line.map((item) => item.original)));
    // As wide as the page's own letters: their words, without the room between them.
    const wordsIn = (line: typeof items) =>
      line.flatMap(({ part }) => wordsOf(part.run)?.slice(part.from, part.to + 1) ?? []);
    const fitOf = (count: number) => {
      const some = lines.slice(0, count);
      const placed = some.map(wordsIn);
      const widest = Math.max(...originals.slice(0, count).map(measure));
      const drawn = placed.flat().reduce((sum, word) => sum + word.end - word.x, 0);
      const natural = placed.flat().reduce((sum, word) => sum + measure(word.text), 0);
      if (count > 1 && known && drawn > 0 && natural > 0) return (drawn / natural) * widest;
      return Math.max(...ends.slice(0, count).map((end, index) => end - starts[index]));
    };

    if (lines.length === 1) {
      const text = lineTexts[0];
      const annotation: TextEditAnnotation = {
        ...edit,
        x: starts[0],
        text,
        originalText: originals[0],
        fitWidth: fitOf(1),
      };
      let narrower: Narrower | undefined;
      if (alone && restText) {
        const chosenText = texts[0].slice(0, texts[0].length - restText.length).trimEnd();
        const lifted = behind.lifted;
        const words = lastWords!;
        const room = words[lastChosen.to + 1].x - words[lastChosen.to].end;
        const width = alone.shown.width;
        narrower = {
          kind: "line",
          rest: restText,
          alone: usable && {
            ...annotation,
            ...coverOf(editOfRun({ ...alone.chosen, ...alone.shown }, usable, base)),
            x: alone.shown.x,
            text: chosenText,
            originalText: originalOf(lastChosen),
            fitWidth: width,
          },
          // A little narrower or wider than the old words, the gap after them hardly changes.
          room: [
            width - edit.fontSize * 0.1,
            width + Math.max(edit.fontSize * 0.05, room - edit.fontSize * 0.22),
          ],
          tail: lifted
            ? {
                text: restText,
                src: lifted.src,
                // As far after the new words as it was after the old ones on the page.
                gap: lifted.box[0] - words[lastChosen.to].end,
                width: lifted.box[2] - lifted.box[0],
                below: annotation.baseline - lifted.box[1],
                above: lifted.box[3] - annotation.baseline,
              }
            : null,
        };
      }
      if (known) chooseOnFocus.current = [0, text.length - (restText ? restText.length + 1 : 0)];
      startEditing(withTextWidth(annotation), true, folded, narrower);
      return;
    }

    // A passage: its lines stand as on the page, and flow when they can.
    const layout = passageLayout(
      lines.map((line, index) => {
        const words = wordsIn(line);
        // Where its letters start and end, as the page draws them, when its words are known.
        return {
          start: words[0]?.x ?? starts[index],
          end: words[words.length - 1]?.end ?? ends[index],
          baseline: line[0].run.baseline,
          fontSize: line[0].run.fontSize,
          text: lineTexts[index],
          firstWord: words[0] ? words[0].end - words[0].x : measure(lineTexts[index].split(" ")[0]),
          gaps: words.slice(1).map((word, at) => word.x - words[at].end),
        };
      }),
    );
    const { joins, place } = layout;
    const flowOf = (count: number) =>
      lineTexts
        .slice(0, count)
        .map((text, index) => text + (index < count - 1 ? joins[index] : ""))
        .join("");
    const flowing = place.wrap !== undefined;
    const passage = (count: number): TextEditAnnotation => ({
      ...edit,
      ...place,
      text: lineTexts.slice(0, count).join("\n"),
      originalText: originals.slice(0, count).join("\n"),
      fitWidth: fitOf(count),
      ...(flowing && { flow: flowOf(count) }),
    });
    const annotation = passage(lines.length);
    const field = fieldOf(annotation);
    // The chosen words in the field: not the rest of the last chosen line, nor the lines after.
    const chosenEnd = flowOf(chosenLines).length - (restText ? restText.length + 1 : 0);
    let narrower: Narrower | undefined;
    if (flowing && usable && head && chosenLines < lines.length) {
      const restFlow = flowOf(lines.length).slice(
        flowOf(chosenLines).length + joins[chosenLines - 1].length,
      );
      narrower = {
        kind: "passage",
        rest: restFlow,
        lines: lines.length - chosenLines,
        alone: {
          ...passage(chosenLines),
          ...coverOf(
            editOfRun({ ...lead.chosen, ...lead.shown, text: originals[0] }, usable, base),
          ),
          continues: true,
        },
      };
    }
    const chosenStart = leading ? join([originalOf(leading)]).length + 1 : 0;
    if (known) {
      chooseOnFocus.current = [
        Math.min(chosenStart, field.length),
        Math.max(0, Math.min(field.length, chosenEnd)),
      ];
    }
    startEditing(withTextWidth(annotation), true, folded, narrower);
  };

  /** Type in place of a line of the page: the same spot, font, size and colour. */
  const openRun = async (
    run: TextRun,
    base: { id: string; page: number },
    point: Point,
    runs = editableRuns,
    /** Which of its words to choose in the field, when not all of them were meant. */
    chosenWords?: { first: number; count: number },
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
    if (chosenWords) {
      const places = [...run.text.matchAll(/\S+/g)];
      const first = places[chosenWords.first];
      const last = places[chosenWords.first + chosenWords.count - 1];
      if (first?.index !== undefined && last?.index !== undefined) {
        chooseOnFocus.current = [first.index, last.index + last[0].length];
      }
    }
    startEditing(editOfRun(run, behind, base), true);
  };

  const eraserRadius = style.eraser === "line" ? tolerance : style.width / 2;
  /** Whether a picture of this page at `box` is one the user added and placed there. */
  const placedHere = (box: Box) => isPlacedPicture?.(pageNumber, box) ?? false;
  const erasable = (item: Annotation): item is ImageAnnotation =>
    isErasablePicture(item, placedHere);
  /** Pictures the user placed in the page, being taken off it for the eraser, by id. */
  const eraserLifts = useRef(new Map<string, Promise<Lifted>>());
  const liftForEraser = (id: string, mode: EraserMode) => {
    const taking = Promise.resolve(lift([id])).catch((error: unknown) => {
      logError("A picture could not be taken off the page:", error);
      return NOTHING_LIFTED;
    });
    eraserLifts.current.set(id, taking);
    void taking.then((taken) => {
      if (eraserLifts.current.get(id) !== taking) return;
      setLifted((previous) => ({
        items: [...previous.items, ...taken.items],
        attached: [...previous.attached, ...taken.attached],
        unseen: [...previous.unseen, ...taken.unseen],
        broken: [...previous.broken, ...taken.broken],
      }));
      if (mode !== "line") return;
      setErased((previous) => {
        const next = new Map(previous);
        for (const item of taken.items) {
          if (item.id === id && item.kind === "image") next.set(id, { ...item, src: "" });
        }
        return next;
      });
    });
  };

  const erase = (from: Point, to: Point) => {
    const mode = style.eraser ?? "part";
    setErased((previous) => {
      const next = new Map(previous);
      for (const item of annotations) {
        const current = next.has(item.id) ? next.get(item.id) : item;
        if (!current) continue;
        // A picture loses the whole of it at once, or its pixels when the button is released.
        if (erasable(current)) {
          if (mode === "line" && touchesBox(current.box, from, to, eraserRadius)) {
            next.set(item.id, current.lifted ? { ...current, src: "" } : null);
          }
          continue;
        }
        const left = eraseItem(current, from, to, eraserRadius, mode);
        if (left !== current) next.set(item.id, left);
      }
      return next;
    });
    // Pictures the user added that are part of the page by now are taken off it first.
    const touched: string[] = [];
    for (const item of items) {
      if (!item.object || !placedHere(item.object.box)) continue;
      if (!touchesBox(item.object.box, from, to, eraserRadius)) continue;
      if (!eraserLifts.current.has(item.id)) liftForEraser(item.id, mode);
      touched.push(item.id);
    }
    if (mode === "line") return;
    const before = cutRef.current;
    const ids = new Set([...(before?.ids ?? []), ...touched]);
    for (const item of annotations) {
      if (erasable(item) && touchesBox(item.box, from, to, eraserRadius)) ids.add(item.id);
    }
    if (!before && ids.size === 0) return;
    const path = before ? [...before.path, ...to] : from === to ? [...from] : [...from, ...to];
    cutRef.current = { path, ids };
    setCut(cutRef.current);
  };

  /** The end of a stroke of the eraser: what it left of everything, as one step to undo. */
  const finishErasing = () => {
    const made = cutRef.current;
    cutRef.current = null;
    const taking = [...eraserLifts.current.values()];
    if (!made && taking.length === 0) {
      if (erased.size > 0) onErase(erased);
      setErased(NOTHING_ERASED);
      return;
    }
    const done = erased;
    const mode = style.eraser ?? "part";
    erasing.current = true;
    const run = async () => {
      const taken = await Promise.all(taking);
      const fromPage = taken.flatMap((each) => each.items).filter(erasable);
      const pictures = [...annotations.filter(erasable), ...fromPage].filter(
        (picture) => made?.ids.has(picture.id) && done.get(picture.id) !== null,
      );
      const next = new Map(done);
      for (const picture of fromPage) {
        // Taken off the page to lose the whole of it.
        if (mode === "line") next.set(picture.id, { ...picture, src: "" });
      }
      const left = await Promise.all(
        pictures.map((picture) =>
          made
            ? erasePicture(picture, made.path, eraserRadius).catch((error: unknown) => {
                logError("The picture could not be erased:", error);
                return picture.src;
              })
            : picture.src,
        ),
      );
      pictures.forEach((picture, index) => {
        const src = left[index];
        // A picture taken off the page leaves its place empty when nothing is left of it.
        next.set(picture.id, src || picture.lifted ? { ...picture, src } : null);
      });
      if (taking.length === 0) {
        if (next.size > 0) onErase(next);
      } else {
        const attached = taken.flatMap((each) => each.attached);
        const changed = [...attached, ...[...next.values()].filter((item) => item !== null)];
        const removed = [...next].flatMap(([id, item]) => (item ? [] : [id]));
        onCommit(changed, removed);
        taken.forEach(learn);
      }
    };
    void run().finally(() => {
      erasing.current = false;
      eraserLifts.current.clear();
      if (taking.length > 0) setLifted(NOTHING_LIFTED);
      setErased(NOTHING_ERASED);
      setCut(null);
    });
  };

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
    return liftItems(page, chosen, usable, annotations, zoom, layers);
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
    endSizing();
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
  // The size buttons and the + and - keys make a selected picture larger or smaller around its
  // middle; a few steps in a row are one change too.
  const sizing = useRef({ factor: 1, timer: 0 });
  const endSizing = () => {
    if (!sizing.current.timer) return;
    window.clearTimeout(sizing.current.timer);
    sizing.current = { factor: 1, timer: 0 };
    keepRef.current();
  };
  const endSizingRef = useRef(endSizing);
  endSizingRef.current = endSizing;
  const sizeBy = (step: number) => {
    if (settling.current || drag.current) return;
    endNudge();
    const { current } = sizing;
    current.factor *= step;
    const { factor } = current;
    window.clearTimeout(current.timer);
    current.timer = window.setTimeout(() => endSizingRef.current(), NUDGE_PAUSE);
    beginChange({
      ids: changeRef.current?.ids ?? selectionRef.current.slice(0, 1),
      apply: (item) => (item.kind === "image" ? (scalePicture(item, factor) as typeof item) : item),
    });
  };
  // Saving, closing and quitting keep the last steps too.
  useEffect(
    () =>
      onFinishTyping(() => {
        endNudgeRef.current();
        endSizingRef.current();
      }),
    [],
  );

  const onKey = (event: globalThis.KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    if (viewerCovered() || target?.closest("input, textarea, select, [role=menu]")) return;
    if (crop && !event.ctrlKey && !event.metaKey && !event.altKey) {
      // Enter cuts the picture to the frame, Escape leaves it whole; nothing else moves it now.
      if (event.key === "Enter" || event.key === "Escape") {
        event.stopPropagation();
        if (event.key === "Enter") keepCrop();
        else setCrop(null);
      }
      event.preventDefault();
      return;
    }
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
    const picture = selectionRef.current.length === 1 && single?.kind === "image";
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      endNudge();
      endSizing();
      removeSelected();
    } else if (picture && (event.key === "+" || event.key === "=" || event.key === "-")) {
      event.preventDefault();
      sizeBy(event.key === "-" ? 1 / SIZE_STEP : SIZE_STEP);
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
      itemAt(items, point, tolerance, layers)?.id ??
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
    const after = choosingAfter.current;
    choosingAfter.current = false;
    if (event.button !== 0 || (editing && !after) || readOnly) return;
    endNudge();
    if (settling.current) return;
    opening.current = null;
    openingWords.current = null;
    const point = toPdf(event);

    if (crop && single?.kind === "image") {
      // The frame or one of its handles is dragged; a press anywhere else cuts the picture.
      const grip = (event.target as Element).closest<SVGElement>("[data-crop]");
      if (grip || insideBox(point, crop.box)) {
        event.preventDefault();
        const handle = grip ? resizeHandles(single)[Number(grip.dataset.crop)] : null;
        drag.current = { mode: "crop", handle, start: point, from: crop.box };
        event.currentTarget.setPointerCapture(event.pointerId);
      } else keepCrop();
      return;
    }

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
        // The pictures of the last stroke are still being erased.
        if (erasing.current) return;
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
          // The word clicked is chosen, as on text not changed yet.
          const word = wordInField(existing, point);
          if (word) chooseOnFocus.current = word;
          break;
        }
        // A click opens the word under it; a drag chooses words, lines or a passage. A drag may
        // start a little beside the text too, as in the margin or between two lines.
        const on = runAt(point);
        const near = on ?? lineNear(point);
        const reach = near && Math.max(4, near.fontSize);
        const besideIt =
          near &&
          !on &&
          point[0] > near.box[0] - reach! * 3 &&
          point[0] < near.box[2] + reach! * 3 &&
          point[1] > near.box[1] - reach! &&
          point[1] < near.box[3] + reach!;
        const run = on ?? (besideIt ? near : undefined);
        if (run) {
          const spot = spotAt(run, [
            Math.min(Math.max(point[0], run.x), run.x + run.width),
            point[1],
          ]);
          drag.current = {
            mode: "words",
            start: point,
            anchor: spot,
            focus: spot,
            moved: false,
            base: { id: base.id, page: base.page },
            beside: !on,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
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
        const over = toPdf(event);
        // Over replaced text, that text opens.
        const edited = annotations.some(
          (item) => item.kind === "textEdit" && insideBox(over, annotationBounds(item)),
        );
        const run = (!edited && runAt(over)) || null;
        if (run !== hoverRun) setHoverRun(run);
        const words = run && wordsOf(run);
        const word = words ? wordAt(words, over[0]) : -1;
        const box = run && words ? boxOfPart({ run, from: word, to: word }) : null;
        if (box?.join() !== hoverWord?.join()) setHoverWord(box);
      } else if (selects && !change) {
        const over = toPdf(event);
        const hit =
          hitTest(annotations, pageNumber, over, tolerance) ??
          itemAt(items, over, tolerance, layers);
        if ((hit?.id ?? null) !== hoverId) setHoverId(hit?.id ?? null);
      }
      return;
    }
    const point = toPdf(event);
    if (current.mode === "crop") {
      if (crop && single?.kind === "image") {
        const { from, handle, start } = current;
        setCrop({ id: crop.id, box: draggedCrop(single.box, from, handle, start, point) });
      }
      return;
    }
    if (current.mode === "words") {
      const away = Math.hypot(point[0] - current.start[0], point[1] - current.start[1]);
      if (!current.moved && away * scale < 3) return;
      current.moved = true;
      const run = runAt(point) ?? lineNear(point);
      if (run) current.focus = spotAt(run, point);
      // The words of the first line were still being found when the drag began.
      if (current.anchor.word < 0 && wordsOf(current.anchor.run)) {
        const { run: first } = current.anchor;
        const start: Point = [
          Math.min(Math.max(current.start[0], first.x), first.x + first.width),
          current.start[1],
        ];
        current.anchor = spotAt(first, start);
      }
      setChoice(chosenBetween(current));
      return;
    }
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
    if (current?.mode === "crop") return;
    if (current?.mode === "words") {
      // Worked out now: what is shown may not have caught up with the last move yet.
      const parts = current.moved ? chosenBetween(current) : null;
      setChoice(null);
      // A click beside the text chooses nothing.
      if (current.moved || !current.beside) void openChosen(current, parts);
      return;
    }
    if (current?.mode === "erase") {
      finishErasing();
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
      const item = itemAt(items, point, tolerance, layers);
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
        return annotation.kind === "textEdit" ? [{ ...annotation, text: "", tail: undefined }] : [];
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

  /** Read the text of the selected picture now, when that can be done. */
  const readSelected = (() => {
    if (!single) return null;
    // A picture added or moved: written into the page, which reads it. One the page has: read
    // now, also when it is too small or one of too many to be read by itself.
    const added = isAddedPicture(single) && canWriteIn(single, annotations);
    const own = items.find((item) => item.id === single.id)?.object;
    const ownPicture = picturesOn && own && own.pictures.length > 0 && page.rotate % 360 === 0;
    if (!(added && onReadPicture) && !ownPicture) return null;
    return () => {
      if (added) {
        onReadPicture?.(single.id);
        return;
      }
      setReadingPicture(single.id);
      readPictureAt(page, own!.box)
        .catch((error: unknown) => logError("The picture could not be read:", error))
        .finally(() => setReadingPicture(null));
    };
  })();

  /**
   * Change the pixels of the selected picture as one step. A picture of the page is taken off
   * it first; a step going on (moving it, sizing it) is kept before.
   */
  const changePicture = (edit: PictureEdit, kept?: Box, tries = 0) => {
    if (single?.kind !== "image" || drag.current) return;
    const waiting =
      settling.current ||
      changeRef.current !== null ||
      sizing.current.timer !== 0 ||
      nudge.current.timer !== 0;
    if (waiting) {
      endNudge();
      endSizing();
      if (changeRef.current && !settling.current) keepChange();
      if (tries < 40) {
        window.setTimeout(() => changePictureRef.current(edit, kept, tries + 1), 50);
      }
      return;
    }
    const { id } = single;
    settling.current = true;
    setChangingPicture(true);
    const run = async () => {
      const taken = await lift([id]);
      const ready = [...taken.items, ...taken.attached];
      const picture = withChanges(annotationsRef.current, ready).find((item) => item.id === id);
      if (picture?.kind !== "image" || !picture.src) return;
      const changed = await editedPicture(picture, edit, kept);
      onCommit([...ready.filter((item) => item.id !== id), changed]);
      learn(taken);
    };
    void run()
      .catch((error: unknown) => logError("The picture could not be changed:", error))
      .finally(() => {
        settling.current = false;
        setChangingPicture(false);
      });
  };
  const changePictureRef = useRef(changePicture);
  changePictureRef.current = changePicture;

  const startCrop = () => {
    if (single?.kind !== "image" || settling.current) return;
    endNudge();
    endSizing();
    setCrop({ id: single.id, box: single.box });
  };
  /** Cut the picture down to the frame, if it was made smaller. */
  const keepCrop = () => {
    setCrop(null);
    if (!crop || single?.kind !== "image" || single.id !== crop.id) return;
    const part = cropPart(boxToView(single.box), boxToView(crop.box));
    if (part) changePicture({ kind: "crop", part }, crop.box);
  };
  const singleId = single?.id ?? null;
  useEffect(() => {
    setCrop((current) => (current && current.id !== singleId ? null : current));
  }, [singleId]);

  const actOnPicture = (action: PictureAction) => {
    if (single?.kind !== "image") return;
    if (action === "crop") {
      if (crop) keepCrop();
      else startCrop();
    } else if (action === "keepCrop") keepCrop();
    else if (action === "cancelCrop") setCrop(null);
    else if (crop) return;
    else if (action === "turnLeft" || action === "turnRight") {
      changePicture({ kind: "turn", clockwise: action === "turnRight" });
    } else if (action === "flipAcross" || action === "flipUpDown") {
      changePicture({ kind: "flip", way: action === "flipAcross" ? "across" : "upDown" });
    } else if (action === "smaller" || action === "larger") {
      sizeBy(action === "smaller" ? 1 / SIZE_STEP : SIZE_STEP);
    } else if (action === "read") readSelected?.();
    else changePicture({ kind: "look", look: action });
  };
  const actOnPictureRef = useRef(actOnPicture);
  actOnPictureRef.current = actOnPicture;
  const seenPictureRequest = useRef(pictureRequest?.seq ?? 0);
  useEffect(() => {
    if (!pictureRequest || pictureRequest.seq <= seenPictureRequest.current) return;
    seenPictureRequest.current = pictureRequest.seq;
    if (pictureRequest.page === pageNumber) actOnPictureRef.current(pictureRequest.action);
  }, [pageNumber, pictureRequest]);

  // The ribbon shows what can be done with the selected picture.
  const selectedPicture =
    single?.kind === "image"
      ? JSON.stringify({
          page: pageNumber,
          id: single.id,
          cropping: crop?.id === single.id,
          canRead: Boolean(readSelected),
          busy: changingPicture || readingPicture === single.id,
        } satisfies SelectedPicture)
      : null;
  useEffect(() => {
    onPictureSelection?.(
      pageNumber,
      selectedPicture ? (JSON.parse(selectedPicture) as SelectedPicture) : null,
    );
  }, [onPictureSelection, pageNumber, selectedPicture]);
  useEffect(() => () => onPictureSelection?.(pageNumber, null), [onPictureSelection, pageNumber]);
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
        const picture = (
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
        if (!cut?.ids.has(annotation.id)) return picture;
        // The eraser's way, taken out of the picture until its pixels are erased.
        const [x1, y1, x2, y2] = annotation.box;
        const [px, py] = cut.path;
        const mask = `${cutMask}-${annotation.id.replace(/[^\w-]/g, "")}`;
        return (
          <g key={key}>
            <mask
              id={mask}
              maskUnits="userSpaceOnUse"
              x={x1}
              y={y1}
              width={x2 - x1}
              height={y2 - y1}
            >
              <rect x={x1} y={y1} width={x2 - x1} height={y2 - y1} fill="white" />
              {cut.path.length <= 2 ? (
                <circle cx={px} cy={py} r={eraserRadius} fill="black" />
              ) : (
                <polyline
                  points={cut.path.join(" ")}
                  stroke="black"
                  strokeWidth={eraserRadius * 2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
              )}
            </mask>
            <g mask={`url(#${mask})`}>{picture}</g>
          </g>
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
    const lines = annotation.kind === "text" ? textLines(annotation.text) : editLines(annotation);
    const boxWidth =
      annotation.kind === "text" ? textWidth(annotation.text, annotation.fontSize, format) : 0;
    const stretch = annotation.kind === "textEdit" ? editStretch(annotation) : 1;
    const placed = annotation.kind === "textEdit" ? measuredLayout(annotation) : null;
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
          const spot = placed?.[index];
          const [start, baseline] = spot
            ? [spot.x, spot.baseline]
            : [
                annotation.x,
                lineBaseline(
                  (annotation as TextAnnotation).y,
                  annotation.fontSize,
                  index,
                  format.lineHeight,
                ),
              ];
          const lineWidth = measureText(line, annotation.fontSize, format);
          const offset =
            annotation.kind === "textEdit"
              ? 0
              : format.align === "center"
                ? (boxWidth - lineWidth) / 2
                : format.align === "right"
                  ? boxWidth - lineWidth
                  : 0;
          const [x, y] = toView([start + offset, baseline]);
          // A filled line: each word where it goes, with more room at each space. The line is
          // drawn narrower around its start, so the words are put that much further apart.
          const spread = spot?.spread ?? 0;
          let before = "";
          const content = spread
            ? line.split(/(?<= )/).map((piece, at) => {
                const along =
                  measureText(before, annotation.fontSize, format) * stretch +
                  (before.split(" ").length - 1) * spread;
                before += piece;
                return (
                  <tspan key={at} x={x + (along * scale) / stretch}>
                    {piece}
                  </tspan>
                );
              })
            : line;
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
              {content}
            </text>
          );
        })}
      </g>
    );
  };

  /** The rest of a line that moved with replaced text, as its letters looked. */
  const renderTail = (annotation: Annotation): ReactNode => {
    if (annotation.kind !== "textEdit" || !annotation.tail) return null;
    const { tail, text } = annotation;
    const drawn =
      measureText(text, annotation.fontSize, textFormat(annotation)) * editStretch(annotation);
    const left = annotation.x + drawn + (drawn ? tail.gap : 0);
    const top = annotation.baseline + tail.above;
    return (
      <image
        key={`${annotation.id}-tail`}
        href={tail.src}
        x={left}
        y={top}
        width={tail.width}
        height={tail.below + tail.above}
        preserveAspectRatio="none"
        // Pictures are drawn downwards from their top, the page upwards from its bottom.
        transform={`translate(0 ${2 * top}) scale(1 -1)`}
      />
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
      textWidth(annotation.originalText ?? annotation.text, annotation.fontSize, format),
    );
    const edge = 1;
    const padding = 3;
    // A passage: its lines as far apart as on the page, the first starting further right.
    const lineHeight = annotation.lineGap ? annotation.lineGap / annotation.fontSize : undefined;
    return {
      left: x - (edge + padding) * stretch,
      top:
        y -
        edge -
        baselineDepth(annotation.fontSize, {
          ...format,
          lineHeight: lineHeight ?? format.lineHeight,
        }) *
          scale,
      transform: stretch !== 1 ? `scaleX(${stretch})` : undefined,
      transformOrigin: "0 0",
      ...(lineHeight && { lineHeight }),
      ...(annotation.indent && { textIndent: (annotation.indent * scale) / stretch }),
      ...(annotation.flow !== undefined &&
        annotation.wrap !== undefined && {
          // A flowing passage wraps in the field where it will on the page.
          whiteSpace: "pre-wrap",
          overflowWrap: "break-word",
          textAlign: annotation.flowAlign ?? "left",
          width:
            ((annotation.wrap - (annotation.hang ?? 0)) * scale) / stretch +
            (edge + padding) * 2 +
            1,
          paddingLeft: padding + ((annotation.hang ?? 0) * scale) / stretch,
          textIndent: (((annotation.indent ?? 0) - (annotation.hang ?? 0)) * scale) / stretch,
        }),
    };
  };

  const editorStyle = (): CSSProperties | undefined => {
    if (!editing || !liveEditing) return undefined;
    const { value } = editing;
    const annotation = liveEditing;
    if (annotation.kind === "note") return undefined;
    const format = textFormat(annotation);
    const css = cssTextStyle(format);
    const widthInPoints =
      textWidth(value || " ", annotation.fontSize, format) +
      (annotation.kind === "textEdit" ? (annotation.indent ?? 0) : 0);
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
        // In a passage Enter starts a new line, as it does in added text.
        (!event.shiftKey && editing?.annotation.kind === "textEdit" && !editing.annotation.lineGap))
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
          {shown.items.map(renderTail)}
        </g>
        {shown.items.map(renderText)}
        {hovered && outline(boxOfItem(hovered), "ann-hover")}
        {marquee && outline(marquee, "ann-marquee")}
        {hoverRun && !editing && !choice && outline(hoverWord ?? hoverRun.box, "ann-hover")}
        {choice?.map((part, index) =>
          outline(boxOfPart(part), "ann-text-choice", `choice-${index}`),
        )}
        {tool === "eraser" && !readOnly && eraserAt && (
          <circle
            className="ann-eraser"
            cx={toView(eraserAt)[0]}
            cy={toView(eraserAt)[1]}
            r={eraserRadius * scale}
          />
        )}
        {selection.map((item) => outline(annotationBounds(item), "ann-selection", item.id))}
        {crop && single?.kind === "image" && single.id === crop.id && (
          <CropFrame
            picture={boxToView(single.box)}
            kept={boxToView(crop.box)}
            handles={resizeHandles(single).map((handle) => {
              if (typeof handle === "string") return null;
              const [x1, y1, x2, y2] = crop.box;
              const at = toView([
                handle.x < 0 ? x1 : handle.x > 0 ? x2 : (x1 + x2) / 2,
                handle.y < 0 ? y1 : handle.y > 0 ? y2 : (y1 + y2) / 2,
              ]);
              return { at, cursor: handleCursor(handle) };
            })}
          />
        )}
        {single &&
          !marquee &&
          !crop &&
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

      {selectionBox && !change && !marquee && !crop && (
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

      {crop && single?.kind === "image" && selectionBox && (
        <div
          className="ann-size ann-crop-buttons"
          role="group"
          aria-label="Crop"
          style={{
            left: Math.max(2, Math.min(viewport.width - 66, selectionBox.left)),
            top: Math.min(viewport.height - 30, selectionBox.top + selectionBox.height + 8),
          }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <button
            aria-label="Cut the picture to the frame"
            data-shortcut="Enter"
            onClick={keepCrop}
          >
            <Check size={14} />
          </button>
          <button
            aria-label="Leave the picture whole"
            data-shortcut="Esc"
            onClick={() => setCrop(null)}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {single?.kind === "image" && selectionBox && !marquee && !crop && (
        <div
          className="ann-size"
          role="group"
          aria-label="Picture size"
          style={{
            // At the right end, after the round button that reads the picture.
            left: Math.max(
              2,
              Math.min(
                viewport.width - 66,
                Math.max(selectionBox.left + 34, selectionBox.left + selectionBox.width - 62),
              ),
            ),
            top: Math.min(viewport.height - 30, selectionBox.top + selectionBox.height + 8),
          }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <button
            aria-label="Make the picture smaller"
            data-shortcut="-"
            onClick={() => sizeBy(1 / SIZE_STEP)}
          >
            <Minus size={14} />
          </button>
          <button
            aria-label="Make the picture larger"
            data-shortcut="+"
            onClick={() => sizeBy(SIZE_STEP)}
          >
            <Plus size={14} />
          </button>
        </div>
      )}

      {single && readSelected && selectionBox && !change && !marquee && !crop && (
        <button
          className="ann-read-text"
          aria-label={
            readingPicture === single.id
              ? "Reading the text in this picture…"
              : "Read the text in this picture"
          }
          aria-busy={readingPicture === single.id}
          disabled={readingPicture === single.id}
          style={{
            left: Math.max(2, Math.min(viewport.width - 30, selectionBox.left)),
            top: Math.min(viewport.height - 30, selectionBox.top + selectionBox.height + 8),
          }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={readSelected}
        >
          <ScanText size={15} />
        </button>
      )}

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
          rows={
            liveEditing?.kind === "textEdit" && liveEditing.flow !== undefined
              ? reflowMeasured(liveEditing, editing.value).length + 1
              : Math.max(1, textLines(editing.value).length)
          }
          placeholder="Type here"
          aria-label={editing.annotation.kind === "text" ? "New text" : "Replacement text"}
          onPointerDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onChange={(event) =>
            setEditing((previous) => previous && { ...previous, value: event.target.value })
          }
          onFocus={(event) => {
            // Words just chosen are chosen in the field too: typing replaces them.
            const chosen = chooseOnFocus.current;
            if (chosen) {
              chooseOnFocus.current = null;
              event.currentTarget.setSelectionRange(...chosen);
              return;
            }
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
