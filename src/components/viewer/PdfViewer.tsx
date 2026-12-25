import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { FormEvent } from "react";
import { ChevronDown } from "lucide-react";
import { useDocumentActions } from "../../hooks/useDocumentActions";
import { viewerCovered } from "../../lib/viewerCovered";
import { useFullscreen } from "../../hooks/useFullscreen";
import { usePdfDocument } from "../../hooks/usePdfDocument";
import {
  boxAround,
  createAnnotationId,
  mergeLineBoxes,
  normalizeBox,
  withChanges,
} from "../../lib/annotations";
import type {
  Annotation,
  Box,
  EquationAnnotation,
  MarkupAnnotation,
  Point,
} from "../../lib/annotations";
import type { PDFDocumentProxy, PDFPageProxy } from "../../lib/pdfjs";
import { bookOffsets, visiblePageRange } from "../../lib/pageWindow";
import { selectedTextRects } from "../../lib/textSelection";
import {
  anchoredScroll,
  BOOK_GAP,
  clampZoom,
  fitViewZoom,
  fitWidthZoom,
  nextRotation,
  stepZoom,
  zoomFromWheel,
} from "../../lib/zoom";
import type { PdfDocumentEntry } from "../../store/documentStore";
import { withTextWidth } from "../../lib/measureText";
import AnnotationLayer from "../editor/AnnotationLayer";
import type { StyleChange } from "../editor/AnnotationLayer";
import EditToolbar from "../editor/EditToolbar";
import type { PictureAction, PictureRequest, SelectedPicture } from "../editor/pictureTools";
import {
  applyTextCase,
  DEFAULT_TOOL_STYLES,
  MARKUP_TOOLS,
  styleFromText,
  TEXT_TOOLS,
  textChanges,
} from "../editor/tools";
import type { EditTool, TextCase, ToolStyle } from "../editor/tools";
import DictionaryPopup from "./DictionaryPopup";
import DetailsDialog from "./DetailsDialog";
import HistoryMenu from "./HistoryMenu";
import OrganizeView from "./OrganizeView";
import OutlineList from "./OutlineList";
import PageView from "./PageView";
import type { PageSize, PageViewport } from "./PageView";
import SearchBar from "./SearchBar";
import { loadAnnotationFonts, loadSystemFonts } from "../../lib/systemFonts";

import { loadOutline } from "../../lib/outline";
import type { OutlineEntry, PdfTarget } from "../../lib/outline";
import { runPdfOperation } from "../../lib/pdfOperationsClient";
import { printPdf } from "../../lib/printPdf";
import { readPosition, storePosition } from "../../lib/readingPositions";
import type { SearchHit } from "../../lib/textSearch";
import { usePreferencesStore } from "../../store/preferencesStore";
import Thumbnail from "./Thumbnail";
import ViewDock from "./ViewDock";
import { isEncryptedPdf } from "../../lib/pdf/encryption";
import { IMAGE_EXTENSIONS, PICTURE_FILES } from "../../lib/convert/formats";
import { pictureSize, readPicture } from "../../lib/insertPicture";
import { logError } from "../../lib/log";
import type { Equation } from "../../lib/math/equation";
import {
  isDesktop,
  pickFilePaths,
  printPdfInSystem,
  printsPdfs,
  readAnyBrowserFile,
  readDocumentPath,
} from "../../lib/platform";
import { useDocumentStore } from "../../store/documentStore";
import { movedPictures, movedPlace } from "../../lib/movedPictures";
import type { MovedPicture } from "../../lib/movedPictures";
import { wasPlaced, writePictureIn } from "../../lib/pictureInPage";
import { readAllPictures } from "../../lib/ocr/readAll";
import { ActualTextReader } from "../../lib/convert/actualText";
import ViewerToolbar from "./ViewerToolbar";
import type { ViewerMode } from "./ViewerToolbar";

const EquationDialog = lazy(() => import("../editor/EquationDialog"));

/** Font size of a new equation, in points. */
const EQUATION_SIZE = 18;

/** Kept until the app quits, also when switching tabs. */
const BARS_HIDDEN_KEY = "pdf-studio.bars-hidden";

/** Pages within this many pixels of the viewport are rendered ahead of time. */
const RENDER_MARGIN = 1500;

const NO_ANNOTATIONS: Annotation[] = [];

type TextItem = Extract<Annotation, { kind: "text" | "textEdit" }>;

const shapeStyle = (annotation: Annotation): Partial<ToolStyle> => ({
  color: annotation.color,
  ...("width" in annotation && annotation.width ? { width: annotation.width } : {}),
});

interface PdfViewerProps {
  document: PdfDocumentEntry;
}

export default function PdfViewer({ document }: PdfViewerProps) {
  const [password, setPassword] = useState<string | undefined>();
  const [mode, setMode] = useState<ViewerMode>("view");
  const state = usePdfDocument(
    (mode === "organize" && document.flattened) || document.bytes,
    password,
  );
  const actions = useDocumentActions(document);
  // Kept here, because the pages are loaded anew after some edits.
  const [book, setBook] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const reading = fullscreen && state.status === "ready";
  useFullscreen(reading, () => setFullscreen(false));

  if (state.status === "loading") {
    return <div className="viewer-message">Opening {document.name}…</div>;
  }
  if (state.status === "error") {
    return (
      <div className="viewer-message is-error" role="alert">
        {state.message}
      </div>
    );
  }
  if (state.status === "password") {
    return <PasswordPrompt incorrect={state.incorrect} onSubmit={setPassword} />;
  }
  return (
    <LoadedViewer
      pdf={state.pdf}
      password={password}
      doc={document}
      actions={actions}
      mode={mode}
      onModeChange={setMode}
      book={book}
      onBookChange={setBook}
      fullscreen={fullscreen}
      onFullscreenChange={setFullscreen}
    />
  );
}

function PasswordPrompt({
  incorrect,
  onSubmit,
}: {
  incorrect: boolean;
  onSubmit: (password: string) => void;
}) {
  const [value, setValue] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit(value);
  };

  return (
    <form className="password-prompt" onSubmit={submit}>
      <h2>This PDF is password protected</h2>
      <p>Enter the password to open it. The password is not stored.</p>
      <input
        type="password"
        value={value}
        autoFocus
        aria-label="PDF password"
        onChange={(event) => setValue(event.target.value)}
      />
      {incorrect && (
        <p className="password-error" role="alert">
          Incorrect password. Try again.
        </p>
      )}
      <button className="primary-button" type="submit">
        Open
      </button>
    </form>
  );
}

interface LoadedViewerProps {
  pdf: PDFDocumentProxy;
  password: string | undefined;
  doc: PdfDocumentEntry;
  actions: ReturnType<typeof useDocumentActions>;
  mode: ViewerMode;
  onModeChange: (mode: ViewerMode) => void;
  /** Two pages side by side. */
  book: boolean;
  onBookChange: (book: boolean) => void;
  /** Only the pages, on the whole screen. */
  fullscreen: boolean;
  onFullscreenChange: (fullscreen: boolean) => void;
}

function LoadedViewer({
  pdf,
  password,
  doc,
  actions,
  mode,
  onModeChange,
  book,
  onBookChange,
  fullscreen,
  onFullscreenChange,
}: LoadedViewerProps) {
  /** The real text of Bangla and other complex scripts, for "Edit existing text". */
  const actualTexts = useMemo(() => new ActualTextReader(doc.bytes), [doc.bytes]);
  /** Encrypted PDFs are shown, but pdf-lib cannot write them back. */
  const encrypted = useMemo(() => isEncryptedPdf(doc.bytes), [doc.bytes]);
  /** Full screen is for reading; the Edit tools wait until it ends. */
  const editing = mode === "edit" && !fullscreen && !encrypted;
  const columns = book ? 2 : 1;
  const scrollRef = useRef<HTMLDivElement>(null);
  const pageElements = useRef(new Map<number, HTMLDivElement>());
  const [baseSize, setBaseSize] = useState<PageSize>({ width: 612, height: 792 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [range, setRange] = useState({ first: 1, last: Math.min(pdf.numPages, 3) });
  const [sidebar, setSidebar] = useState<"pages" | "outline" | null>(() =>
    usePreferencesStore.getState().preferences.showThumbnails ? "pages" : null,
  );
  // "Open PDFs at: Fit to width" is applied once, when the first page's size is known.
  const fitOnOpen = useRef(usePreferencesStore.getState().preferences.defaultZoom === "fit-width");

  // Search: a floating bar (Ctrl/Cmd+F) whose matches are highlighted on the pages.
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchFocus, setSearchFocus] = useState(0);
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [activeHit, setActiveHit] = useState(-1);
  const onSearchResults = useCallback((hits: SearchHit[], active: number) => {
    setSearchHits(hits);
    setActiveHit(active);
  }, []);
  const closeSearch = useCallback(() => setSearchOpen(false), []);
  const pendingScrollPage = useRef<number | null>(null);
  /** The page this PDF was left at, until it has been scrolled to. */
  const resumePage = useRef<number | null>(Math.min(pdf.numPages, readPosition(doc.id, doc.path)));
  const keepPositions = usePreferencesStore((state) => state.preferences.rememberRecent);
  useEffect(() => {
    if (resumePage.current === null) storePosition(doc.id, doc.path, currentPage, keepPositions);
  }, [currentPage, doc.id, doc.path, keepPositions]);

  // The contents list is read when it is first shown, and again after the PDF changed.
  const [outline, setOutline] = useState<OutlineEntry[] | null>(null);
  const showOutline = sidebar === "outline";
  useEffect(() => {
    if (!showOutline) return;
    let cancelled = false;
    loadOutline(pdf)
      .catch((error: unknown) => {
        logError("The contents list could not be read:", error);
        return [];
      })
      .then((entries) => !cancelled && setOutline(entries));
    return () => {
      cancelled = true;
    };
  }, [pdf, showOutline]);
  const [detailsOpen, setDetailsOpen] = useState(false);
  /** Book view and full screen fit the pages to the window until the user zooms. */
  const autoFit = useRef(false);
  const zoomBeforeFit = useRef<number | null>(null);

  // Edit mode.
  const [tool, setTool] = useState<EditTool>("select");
  const [toolStyles, setToolStyles] = useState(DEFAULT_TOOL_STYLES);
  /** The selected items, all on one page. */
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const selectedId = selectedIds.length === 1 ? selectedIds[0] : null;
  // A picture the user added is written into its page once it is placed: when it is no longer
  // selected. Its text is then read, and works like the text of the page's own pictures.
  const selectedRef = useRef(selectedIds);
  useEffect(() => {
    const before = selectedRef.current;
    selectedRef.current = selectedIds;
    for (const id of before) {
      if (selectedIds.includes(id)) continue;
      void writePictureIn(doc.id, id, () => !selectedRef.current.includes(id));
    }
  }, [doc.id, selectedIds]);
  const [selectAll, setSelectAll] = useState({ page: 0, seq: 0 });

  // Reading the pictures of every page, from the toolbar.
  const readingAll = useRef<AbortController | null>(null);
  const [readsAll, setReadsAll] = useState(false);
  const readAll = async () => {
    const store = useDocumentStore.getState();
    if (readingAll.current) {
      // Stops at once; pages being read are finished in the background and kept.
      readingAll.current.abort();
      readingAll.current = null;
      setReadsAll(false);
      store.setStatus("");
      return;
    }
    const preferences = usePreferencesStore.getState();
    if (!preferences.preferences.readPictures) preferences.update({ readPictures: true });
    const stop = new AbortController();
    readingAll.current = stop;
    setReadsAll(true);
    store.setStatus("Reading the text in the pictures…");
    try {
      const lines = await readAllPictures(
        pdf,
        (done, total) =>
          store.setStatus(`Reading the text in the pictures: page ${done} of ${total}…`),
        stop.signal,
      );
      if (lines === null) return;
      store.setStatus(
        lines > 0
          ? "The text in every picture is read: select, search and edit it anywhere."
          : "No text was found in the pictures of this PDF.",
      );
      window.setTimeout(() => {
        if (!readingAll.current) useDocumentStore.getState().setStatus("");
      }, 5000);
    } catch (error) {
      if (stop.signal.aborted) return;
      logError("Reading the pictures of the PDF failed:", error);
      store.setStatus("");
      store.setError("The pictures of this PDF could not be read.");
    } finally {
      if (readingAll.current === stop) {
        readingAll.current = null;
        setReadsAll(false);
      }
    }
  };
  // Another PDF, or this one closed: its reading stops.
  useEffect(
    () => () => {
      if (!readingAll.current) return;
      readingAll.current.abort();
      useDocumentStore.getState().setStatus("");
    },
    [pdf],
  );
  const [styleChange, setStyleChange] = useState<StyleChange | null>(null);
  /** The picture selected on one of the pages, and the ribbon's last request for it. */
  const [selectedPicture, setSelectedPicture] = useState<SelectedPicture | null>(null);
  const [pictureRequest, setPictureRequest] = useState<PictureRequest | null>(null);
  const showSelectedPicture = useCallback(
    (page: number, picture: SelectedPicture | null) =>
      setSelectedPicture((previous) => picture ?? (previous?.page === page ? null : previous)),
    [],
  );
  const [editingStyle, setEditingStyle] = useState<Partial<ToolStyle> | null>(null);
  // The toolbar and the Edit ribbon can be hidden together, to give the page more room.
  const [barsHidden, setBarsHidden] = useState(() => {
    try {
      return window.sessionStorage.getItem(BARS_HIDDEN_KEY) === "1";
    } catch {
      return false;
    }
  });
  const toggleBars = () =>
    setBarsHidden((value) => {
      try {
        window.sessionStorage.setItem(BARS_HIDDEN_KEY, value ? "0" : "1");
      } catch {
        // Not remembered; the bars still hide.
      }
      return !value;
    });
  // Installed fonts are read once when editing starts, for the font menu and "Edit text".
  useEffect(() => {
    if (mode === "edit") void loadSystemFonts();
  }, [mode]);
  const viewports = useRef(new Map<number, PageViewport>());
  const { updateAnnotations, flattenAnnotations } = actions;

  // Pinch zoom: `zoom` follows the fingers for layout, `renderZoom` (what canvases are drawn
  // at) catches up once the gesture pauses, so pinching stays smooth on long documents.
  const [renderZoom, setRenderZoom] = useState(1);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const pinching = useRef(false);
  const pinchTimer = useRef<number | undefined>(undefined);
  /** Point under the fingers, kept still while zooming (content coordinates at `baseZoom`). */
  const pinchAnchor = useRef<{
    x: number;
    y: number;
    contentX: number;
    contentY: number;
    baseZoom: number;
  } | null>(null);

  useEffect(() => {
    if (pinching.current) {
      const timer = window.setTimeout(() => setRenderZoom(zoom), 180);
      return () => window.clearTimeout(timer);
    }
    setRenderZoom(zoom);
  }, [zoom]);

  // Page 1's size is used for placeholders and for "fit width".
  useEffect(() => {
    let cancelled = false;
    void pdf.getPage(1).then((page) => {
      if (cancelled) return;
      const viewport = page.getViewport({ scale: 1, rotation: (page.rotate + rotation) % 360 });
      setBaseSize({ width: viewport.width, height: viewport.height });
      if (resumePage.current !== null) {
        pendingScrollPage.current = resumePage.current;
        resumePage.current = null;
      }
      if (fitOnOpen.current && scrollRef.current && !autoFit.current) {
        fitOnOpen.current = false;
        setZoom(fitWidthZoom(scrollRef.current.clientWidth, viewport.width));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [pdf, rotation]);

  const registerElement = useCallback((pageNumber: number, element: HTMLDivElement | null) => {
    if (element) pageElements.current.set(pageNumber, element);
    else pageElements.current.delete(pageNumber);
  }, []);

  const updateFromScroll = useCallback(() => {
    const container = scrollRef.current;
    if (!container) return;
    const offsets: Array<{ top: number; bottom: number }> = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const element = pageElements.current.get(pageNumber);
      const top = element?.offsetTop ?? 0;
      offsets.push({ top, bottom: top + (element?.offsetHeight ?? 0) });
    }
    const next = visiblePageRange(
      columns === 2 ? bookOffsets(offsets) : offsets,
      container.scrollTop,
      container.clientHeight,
      RENDER_MARGIN,
    );
    setRange((previous) =>
      previous.first === next.first && previous.last === next.last
        ? previous
        : { first: next.first, last: next.last },
    );
    setCurrentPage(next.current);
  }, [pdf, columns]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(updateFromScroll);
    };
    container.addEventListener("scroll", onScroll, { passive: true });
    const resizeObserver = new ResizeObserver(onScroll);
    resizeObserver.observe(container);
    onScroll();
    return () => {
      cancelAnimationFrame(frame);
      container.removeEventListener("scroll", onScroll);
      resizeObserver.disconnect();
    };
  }, [updateFromScroll, mode]);

  const goToPage = useCallback((pageNumber: number) => {
    const element = pageElements.current.get(pageNumber);
    const container = scrollRef.current;
    if (element && container) container.scrollTop = element.offsetTop - 16;
  }, []);

  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;
  /** Where links and contents entries were followed from, most recent last. */
  const [returns, setReturns] = useState<Array<{ page: number; offset: number }>>([]);
  const goToTarget = useCallback(
    async ({ page: pageNumber, point }: PdfTarget) => {
      const container = scrollRef.current;
      const from = currentPageRef.current;
      const fromElement = pageElements.current.get(from);
      if (!container || !fromElement) return;
      const offset = (container.scrollTop - fromElement.offsetTop) / zoomRef.current;
      if (pageNumber !== from) {
        setReturns((list) => [...list.slice(-19), { page: from, offset }]);
      }
      const page = await pdf.getPage(pageNumber);
      const element = pageElements.current.get(pageNumber);
      if (!element) return;
      const viewport = page.getViewport({
        scale: zoomRef.current,
        rotation: (page.rotate + rotation) % 360,
      });
      const y = point ? viewport.convertToViewportPoint(...point)[1] : 0;
      // Some PDFs name a place outside the page.
      const top = Math.max(0, Math.min(viewport.height, y));
      container.scrollTop = element.offsetTop + top - 16;
    },
    [pdf, rotation],
  );
  const goBack = useCallback(() => {
    const place = returns.at(-1);
    const container = scrollRef.current;
    const element = place && pageElements.current.get(place.page);
    setReturns((list) => list.slice(0, -1));
    if (element && container) {
      container.scrollTop = element.offsetTop + place.offset * zoomRef.current;
    }
  }, [returns]);

  // Keep the current page in view when the zoom or rotation changes layout.
  const changeLayout = (update: () => void) => {
    autoFit.current = false;
    pendingScrollPage.current = currentPage;
    update();
  };
  useLayoutEffect(() => {
    const anchor = pinchAnchor.current;
    const container = scrollRef.current;
    if (anchor && container) {
      const ratio = zoom / anchor.baseZoom;
      container.scrollLeft = anchoredScroll(anchor.contentX, anchor.x, ratio);
      container.scrollTop = anchoredScroll(anchor.contentY, anchor.y, ratio);
      pinchAnchor.current = null;
      updateFromScroll();
      return;
    }
    if (pendingScrollPage.current === null) return;
    goToPage(pendingScrollPage.current);
    pendingScrollPage.current = null;
    updateFromScroll();
  }, [zoom, rotation, baseSize, goToPage, updateFromScroll]);

  const setZoomKeepingPage = useCallback(
    (next: number) => {
      if (Math.abs(next - zoomRef.current) < 0.005) {
        goToPage(currentPageRef.current);
        return;
      }
      pendingScrollPage.current = currentPageRef.current;
      setZoom(next);
    },
    [goToPage],
  );
  const fitPages = useCallback(() => {
    const container = scrollRef.current;
    if (!container || !autoFit.current || container.clientHeight === 0) return;
    setZoomKeepingPage(
      fitViewZoom(
        { width: container.clientWidth, height: container.clientHeight },
        baseSize,
        columns,
      ),
    );
  }, [baseSize, columns, setZoomKeepingPage]);

  // Entering book view or full screen fits the pages; leaving both brings the old zoom back.
  useLayoutEffect(() => {
    if (book || fullscreen) {
      zoomBeforeFit.current ??= zoomRef.current;
      autoFit.current = true;
    } else if (zoomBeforeFit.current !== null) {
      autoFit.current = false;
      setZoomKeepingPage(zoomBeforeFit.current);
      zoomBeforeFit.current = null;
    }
  }, [book, fullscreen, setZoomKeepingPage]);
  // Also when the window changes size, which it does step by step on the way to full screen.
  useLayoutEffect(() => {
    const container = scrollRef.current;
    if (!container || (!book && !fullscreen)) return;
    fitPages();
    const observer = new ResizeObserver(fitPages);
    observer.observe(container);
    return () => observer.disconnect();
  }, [book, fullscreen, fitPages, mode]);

  const zoomIn = () => changeLayout(() => setZoom((value) => stepZoom(value, 1)));
  const zoomOut = () => changeLayout(() => setZoom((value) => stepZoom(value, -1)));
  const zoomTo = (next: number) => changeLayout(() => setZoom(next));
  const fitPage = () => {
    const container = scrollRef.current;
    if (!container) return;
    const size = { width: container.clientWidth, height: container.clientHeight };
    zoomTo(fitViewZoom(size, baseSize, columns));
  };
  const fitWidth = () =>
    changeLayout(() =>
      setZoom(
        fitWidthZoom(
          (scrollRef.current?.clientWidth ?? 0) - (columns - 1) * BOOK_GAP,
          baseSize.width * columns,
        ),
      ),
    );
  const rotate = (delta: 90 | -90) => {
    pendingScrollPage.current = currentPage;
    setRotation((value) => nextRotation(value, delta));
  };

  // Two-finger pinch on a trackpad (and Ctrl + mouse wheel) zooms around the pointer.
  // Chromium-based webviews report a pinch as a wheel event with ctrlKey set; Safari's
  // WebKit (the macOS app) reports it as gesture events with a scale.
  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;

    const markPinching = () => {
      pinching.current = true;
      window.clearTimeout(pinchTimer.current);
      pinchTimer.current = window.setTimeout(() => {
        pinching.current = false;
      }, 250);
    };
    const zoomAt = (next: number, clientX: number, clientY: number) => {
      const target = clampZoom(next);
      if (Math.abs(target - zoomRef.current) < 0.001) return;
      if (!pinchAnchor.current) {
        const rect = container.getBoundingClientRect();
        const x = clientX - rect.left;
        const y = clientY - rect.top;
        pinchAnchor.current = {
          x,
          y,
          contentX: container.scrollLeft + x,
          contentY: container.scrollTop + y,
          baseZoom: zoomRef.current,
        };
      }
      zoomRef.current = target;
      autoFit.current = false;
      setZoom(target);
    };

    let gestureActive = false;
    let gestureStartZoom = 1;
    type GestureEvent = Event & { scale: number; clientX: number; clientY: number };

    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey || gestureActive) return;
      event.preventDefault();
      markPinching();
      zoomAt(zoomFromWheel(zoomRef.current, event.deltaY), event.clientX, event.clientY);
    };
    const onGestureStart = (event: Event) => {
      event.preventDefault();
      gestureActive = true;
      gestureStartZoom = zoomRef.current;
    };
    const onGestureChange = (event: Event) => {
      event.preventDefault();
      const gesture = event as GestureEvent;
      markPinching();
      zoomAt(gestureStartZoom * gesture.scale, gesture.clientX, gesture.clientY);
    };
    const onGestureEnd = (event: Event) => {
      event.preventDefault();
      gestureActive = false;
    };

    container.addEventListener("wheel", onWheel, { passive: false });
    container.addEventListener("gesturestart", onGestureStart);
    container.addEventListener("gesturechange", onGestureChange);
    container.addEventListener("gestureend", onGestureEnd);
    return () => {
      container.removeEventListener("wheel", onWheel);
      container.removeEventListener("gesturestart", onGestureStart);
      container.removeEventListener("gesturechange", onGestureChange);
      container.removeEventListener("gestureend", onGestureEnd);
      window.clearTimeout(pinchTimer.current);
    };
  }, [mode]);

  // Ctrl/Cmd + plus, minus, and 0 control the zoom like in other viewers.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || viewerCovered()) return;
      if (["=", "+", "-", "0"].includes(event.key)) autoFit.current = false;
      if (event.key === "=" || event.key === "+") {
        event.preventDefault();
        pendingScrollPage.current = currentPage;
        setZoom((value) => stepZoom(value, 1));
      } else if (event.key === "-") {
        event.preventDefault();
        pendingScrollPage.current = currentPage;
        setZoom((value) => stepZoom(value, -1));
      } else if (event.key === "0") {
        event.preventDefault();
        pendingScrollPage.current = currentPage;
        setZoom(1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentPage]);

  const registerViewport = useCallback((pageNumber: number, viewport: PageViewport | null) => {
    if (viewport) viewports.current.set(pageNumber, viewport);
    else viewports.current.delete(pageNumber);
  }, []);

  /** The line width of the selected drawing while its slider is moved. */
  const [widthPreview, setWidthPreview] = useState<number | null>(null);
  const annotationsByPage = useMemo(() => {
    const byPage = new Map<number, Annotation[]>();
    for (const item of doc.annotations) {
      const annotation =
        widthPreview !== null && item.id === selectedId && "width" in item && item.kind !== "text"
          ? ({ ...item, width: widthPreview } as Annotation)
          : item;
      const list = byPage.get(annotation.page);
      if (list) list.push(annotation);
      else byPage.set(annotation.page, [annotation]);
    }
    return byPage;
  }, [doc.annotations, selectedId, widthPreview]);

  const addAnnotation = useCallback(
    (annotation: Annotation) => updateAnnotations((list) => [...list, annotation]),
    [updateAnnotations],
  );
  const changeAnnotation = useCallback(
    (annotation: Annotation) =>
      updateAnnotations((list) =>
        list.map((item) => (item.id === annotation.id ? annotation : item)),
      ),
    [updateAnnotations],
  );
  const commitAnnotations = useCallback(
    (changed: Annotation[], removed: string[] = []) => {
      if (changed.length === 0 && removed.length === 0) return;
      updateAnnotations((list) => withChanges(list, changed, removed));
    },
    [updateAnnotations],
  );
  const removeAnnotation = useCallback(
    (id: string) => {
      commitAnnotations([], [id]);
      setSelectedIds((current) => current.filter((other) => other !== id));
    },
    [commitAnnotations],
  );

  const eraseInk = useCallback(
    (changed: ReadonlyMap<string, Annotation | null>) =>
      updateAnnotations((list) =>
        list.flatMap((item) => {
          const left = changed.has(item.id) ? changed.get(item.id) : item;
          return left ? [left] : [];
        }),
      ),
    [updateAnnotations],
  );

  const changeTool = (next: EditTool) => {
    setTool(next);
    if (next !== "select") setSelectedIds([]);
  };
  const selectedText = doc.annotations.find(
    (annotation) =>
      annotation.id === selectedId &&
      (annotation.kind === "text" || annotation.kind === "textEdit"),
  ) as TextItem | undefined;
  /** A selected drawing or equation, whose colour can be changed. */
  const selectedShape = doc.annotations.find(
    (annotation) =>
      annotation.id === selectedId && !["text", "textEdit", "image"].includes(annotation.kind),
  );
  /** The toolbar shows the formatting of the text being typed or selected. */
  const toolbarStyle: ToolStyle = {
    ...toolStyles[tool],
    ...(editingStyle ??
      (selectedText
        ? styleFromText(selectedText)
        : selectedShape
          ? shapeStyle(selectedShape)
          : {})),
  };
  const showTextFormat = TEXT_TOOLS.has(tool) || Boolean(selectedText) || Boolean(editingStyle);

  const changeToolStyle = (change: Partial<ToolStyle>) => {
    // New text being typed picks the change up from here.
    setStyleChange((previous) => ({ seq: (previous?.seq ?? 0) + 1, change }));
    if (selectedText) {
      changeAnnotation(
        withTextWidth({ ...selectedText, ...textChanges(selectedText, change) } as TextItem),
      );
    } else if (selectedShape) {
      changeAnnotation({
        ...selectedShape,
        ...(change.color && { color: change.color }),
        ...(change.width && "width" in selectedShape && { width: change.width }),
      });
      if (tool === "select") return;
    }
    // Replaced text keeps each original's style, so only other tools remember a change.
    if (tool !== "editText" && !(selectedText && tool === "select")) {
      setToolStyles((styles) => ({ ...styles, [tool]: { ...styles[tool], ...change } }));
    }
  };

  const changeTextCase = (textCase: TextCase) => {
    // Text being typed is changed in its field; it is saved when the typing ends.
    if (editingStyle) {
      setStyleChange((previous) => ({ seq: (previous?.seq ?? 0) + 1, change: {}, textCase }));
      return;
    }
    if (!selectedText) return;
    changeAnnotation(
      withTextWidth({ ...selectedText, text: applyTextCase(selectedText.text, textCase) }),
    );
  };

  const pictureForRibbon =
    selectedPicture && selectedIds.includes(selectedPicture.id) ? selectedPicture : null;
  const askPicture = (action: PictureAction) => {
    if (!pictureForRibbon) return;
    const { page } = pictureForRibbon;
    setPictureRequest((previous) => ({ seq: (previous?.seq ?? 0) + 1, page, action }));
  };

  /** Put a sign at the cursor, or at the end of the selected text. */
  const insertSymbol = (symbol: string) => {
    if (editingStyle) {
      setStyleChange((previous) => ({
        seq: (previous?.seq ?? 0) + 1,
        change: {},
        insert: symbol,
      }));
    } else if (selectedText) {
      changeAnnotation(withTextWidth({ ...selectedText, text: selectedText.text + symbol }));
    }
  };

  /** The middle of the part of the current page that is in view, for new items. */
  const insertionPlace = async () => {
    const page = await pdf.getPage(currentPage);
    const container = scrollRef.current?.getBoundingClientRect();
    const element = pageElements.current.get(currentPage)?.getBoundingClientRect();
    const viewport = viewports.current.get(currentPage);
    const [x1, y1, x2, y2] = page.view;
    let center: Point = [(x1 + x2) / 2, (y1 + y2) / 2];
    if (container && element && viewport) {
      const left = Math.max(container.left, element.left);
      const right = Math.min(container.right, element.right);
      const top = Math.max(container.top, element.top);
      const bottom = Math.min(container.bottom, element.bottom);
      if (right > left && bottom > top) {
        center = viewport.convertToPdfPoint(
          (left + right) / 2 - element.left,
          (top + bottom) / 2 - element.top,
        ) as Point;
      }
    }
    const { width, height } = page.getViewport({ scale: 1 });
    return { page: currentPage, center, turn: page.rotate, width, height };
  };
  /** Add an item and select it, ready to be moved and resized. */
  const placeItem = (annotation: Annotation) => {
    addAnnotation(annotation);
    setTool("select");
    setSelectedIds([annotation.id]);
  };

  const pictureInput = useRef<HTMLInputElement>(null);
  const insertPicture = async (load: () => Promise<{ bytes: Uint8Array } | null>) => {
    try {
      const file = await load();
      if (!file) return;
      const picture = await readPicture(file.bytes);
      const place = await insertionPlace();
      const [width, height] = pictureSize(picture, place);
      placeItem({
        id: createAnnotationId(),
        page: place.page,
        kind: "image",
        color: "#000000",
        src: picture.src,
        box: boxAround(place.center, width, height, place.turn),
        turn: place.turn,
      });
    } catch (error) {
      logError("The picture could not be added:", error);
      useDocumentStore
        .getState()
        .setError(error instanceof Error ? error.message : "The picture could not be added.");
    }
  };
  const choosePicture = () => {
    if (!isDesktop()) {
      pictureInput.current?.click();
      return;
    }
    void insertPicture(async () => {
      const [path] = await pickFilePaths(
        [{ name: "Pictures", extensions: IMAGE_EXTENSIONS }],
        false,
      );
      return path ? readDocumentPath(path) : null;
    });
  };

  /** The equation window: for a new equation, or to change one on the page. */
  const [equation, setEquation] = useState<EquationAnnotation | "new" | null>(null);
  const finishEquation = async (tex: string, drawing: Equation) => {
    const target = equation;
    setEquation(null);
    if (!target) return;
    const place = target === "new" ? await insertionPlace() : null;
    const turn = place ? place.turn : ((target as EquationAnnotation).turn ?? 0);
    const size = drawing.size;
    if (place) {
      const scale = Math.min(EQUATION_SIZE / 1000, (place.width * 0.85) / size[0]);
      placeItem({
        id: createAnnotationId(),
        page: place.page,
        kind: "equation",
        color: "#111111",
        tex,
        ...drawing,
        box: boxAround(place.center, size[0] * scale, size[1] * scale, turn),
        turn,
      });
      return;
    }
    // A changed equation keeps its letter size and its middle.
    const old = target as EquationAnnotation;
    const [x1, y1, x2, y2] = old.box;
    const scale = (turn % 180 === 0 ? x2 - x1 : y2 - y1) / old.size[0];
    changeAnnotation({
      ...old,
      tex,
      ...drawing,
      box: boxAround([(x1 + x2) / 2, (y1 + y2) / 2], size[0] * scale, size[1] * scale, turn),
    });
  };

  // "Organize pages" shows a copy with the items written in; in the other modes they stay
  // editable. Undo and the history can bring items back while the pages are shown.
  const unwritten = doc.annotations.length > 0 && !doc.flattened;
  useEffect(() => {
    if (mode === "organize" && unwritten) void flattenAnnotations();
  }, [doc.annotations, flattenAnnotations, mode, unwritten]);

  const changeMode = async (next: ViewerMode) => {
    if (next === mode || (encrypted && next !== "view")) return;
    if (next === "organize" && !(await flattenAnnotations())) {
      return;
    }
    setSelectedIds([]);
    onModeChange(next);
  };

  // Highlight, underline and strikethrough mark the text selected on the page.
  useEffect(() => {
    if (!editing || !MARKUP_TOOLS.has(tool)) return;
    const kind = tool as MarkupAnnotation["kind"];
    const color = toolStyles[tool].color;
    let timer = 0;
    const markSelection = () => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed) return;
      const rects = selectedTextRects(selection);
      if (rects.length === 0) return;
      const created: Annotation[] = [];
      for (const [pageNumber, element] of pageElements.current) {
        const viewport = viewports.current.get(pageNumber);
        if (!viewport) continue;
        const page = element.getBoundingClientRect();
        const boxes: Box[] = [];
        for (const rect of rects) {
          const centerX = (rect.left + rect.right) / 2;
          const centerY = (rect.top + rect.bottom) / 2;
          if (
            centerX < page.left ||
            centerX > page.right ||
            centerY < page.top ||
            centerY > page.bottom
          ) {
            continue;
          }
          const [x1, y1] = viewport.convertToPdfPoint(rect.left - page.left, rect.top - page.top);
          const [x2, y2] = viewport.convertToPdfPoint(
            rect.right - page.left,
            rect.bottom - page.top,
          );
          boxes.push(normalizeBox(x1, y1, x2, y2));
        }
        const lines = mergeLineBoxes(boxes);
        if (lines.length > 0) {
          created.push({ id: createAnnotationId(), page: pageNumber, kind, color, rects: lines });
        }
      }
      if (created.length > 0) {
        updateAnnotations((list) => [...list, ...created]);
        selection.removeAllRanges();
      }
    };
    // Wait for the browser to finish updating the selection.
    const onPointerUp = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(markSelection, 0);
    };
    document.addEventListener("pointerup", onPointerUp);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerup", onPointerUp);
    };
  }, [editing, tool, toolStyles, updateAnnotations]);

  /** The printing that is being prepared; null when there is none. */
  const [printing, setPrinting] = useState<{ page: number; cancel: () => void } | null>(null);
  const print = async () => {
    if (printing || actions.busy) return;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    setPrinting({ page: 0, cancel });
    await actions.runTask(async () => {
      const { annotations } = doc;
      // Marks that are not in the PDF yet are printed too.
      const marked =
        annotations.length > 0
          ? await runPdfOperation(
              "applyAnnotations",
              doc.bytes,
              annotations,
              await loadAnnotationFonts(annotations),
            )
          : null;
      if (printsPdfs()) {
        await printPdfInSystem(marked ?? doc.bytes, password);
        return;
      }
      await printPdf(marked ?? pdf, (page) => setPrinting({ page, cancel }), controller.signal);
    });
    setPrinting(null);
  };
  const printRef = useRef(print);
  printRef.current = print;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (viewerCovered()) return;
      const mod = event.ctrlKey || event.metaKey;
      if (mod && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "p") {
        event.preventDefault();
        void printRef.current();
      } else if (event.altKey && !mod && event.key === "ArrowLeft" && returns.length > 0) {
        if ((event.target as HTMLElement | null)?.closest("input, textarea, select")) return;
        event.preventDefault();
        goBack();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [goBack, returns.length]);

  // Ctrl/Cmd+A selects everything on the page in view; Escape clears the selection. The keys that
  // change the selected items are handled where those are drawn (AnnotationLayer).
  useEffect(() => {
    if (!editing) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (viewerCovered() || target?.closest("input, textarea, select")) return;
      const mod = event.ctrlKey || event.metaKey;
      if (mod && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "a") {
        if (tool !== "select") return;
        event.preventDefault();
        setSelectAll(({ seq }) => ({ page: currentPage, seq: seq + 1 }));
      } else if (event.key === "Escape") {
        setSelectedIds([]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentPage, editing, tool]);

  const renderOverlay =
    doc.annotations.length > 0 || mode === "edit"
      ? (page: PDFPageProxy, viewport: PageViewport) => (
          <AnnotationLayer
            page={page}
            pageNumber={page.pageNumber}
            viewport={viewport}
            annotations={annotationsByPage.get(page.pageNumber) ?? NO_ANNOTATIONS}
            tool={tool}
            style={toolStyles[tool]}
            selectedIds={selectedIds}
            readOnly={!editing}
            onSelect={setSelectedIds}
            onCommit={commitAnnotations}
            selectAll={selectAll.page === page.pageNumber ? selectAll.seq : 0}
            onAdd={addAnnotation}
            onChange={changeAnnotation}
            onRemove={removeAnnotation}
            onErase={eraseInk}
            isPlacedPicture={(page, box) => wasPlaced(doc.id, page, box)}
            onOpen={(item) => item.kind === "equation" && setEquation(item)}
            onReadPicture={(id) => {
              setSelectedIds((current) => current.filter((other) => other !== id));
              void writePictureIn(doc.id, id);
            }}
            registerViewport={registerViewport}
            styleChange={styleChange}
            onEditingStyle={setEditingStyle}
            onFormatShortcut={(key) => changeToolStyle({ [key]: !toolbarStyle[key] })}
            actualTexts={actualTexts}
            pictureRequest={pictureRequest}
            onPictureSelection={showSelectedPicture}
          />
        )
      : undefined;

  const pageNumbers = Array.from({ length: pdf.numPages }, (_, index) => index + 1);

  /** Pictures moved or removed and not written into their page yet, by page. */
  const movedByPage = useMemo(() => {
    const byPage = new Map<number, MovedPicture[]>();
    for (const picture of movedPictures(doc.annotations)) {
      byPage.set(picture.page, [...(byPage.get(picture.page) ?? []), picture]);
    }
    return byPage;
  }, [doc.annotations]);

  const highlightsByPage = useMemo(() => {
    const byPage = new Map<number, { boxes: Box[]; active: Box[] }>();
    searchHits.forEach((hit, index) => {
      let entry = byPage.get(hit.page);
      if (!entry) {
        entry = { boxes: [], active: [] };
        byPage.set(hit.page, entry);
      }
      // Text in a moved picture is found where the picture is now.
      const moved = movedByPage.get(hit.page) ?? [];
      const boxes = hit.boxes.flatMap((box) => {
        const place = movedPlace(box, moved);
        return place ? [place] : [];
      });
      if (index === activeHit) entry.active.push(...boxes);
      else entry.boxes.push(...boxes);
    });
    return byPage;
  }, [activeHit, movedByPage, searchHits]);

  // Bring the chosen match into view, about a third of the way down the window.
  const active = activeHit >= 0 ? searchHits[activeHit] : undefined;
  const activeKey = active ? `${active.page}:${active.start}` : "";
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void pdf.getPage(active.page).then((page) => {
      const container = scrollRef.current;
      const element = pageElements.current.get(active.page);
      if (cancelled || !container || !element || !active.boxes[0]) return;
      const viewport = page.getViewport({
        scale: zoomRef.current,
        rotation: (page.rotate + rotation) % 360,
      });
      const [box] = active.boxes;
      const [x1, y1] = viewport.convertToViewportPoint(box[0], box[1]);
      const [x2, y2] = viewport.convertToViewportPoint(box[2], box[3]);
      const top = element.offsetTop + Math.min(y1, y2);
      const left = element.offsetLeft + Math.min(x1, x2);
      container.scrollTo({
        top: Math.max(0, top - container.clientHeight * 0.35),
        left:
          left < container.scrollLeft || left > container.scrollLeft + container.clientWidth - 40
            ? Math.max(0, left - container.clientWidth / 3)
            : container.scrollLeft,
      });
    });
    return () => {
      cancelled = true;
    };
    // Only when the chosen match changes, not as more results stream in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey, pdf]);

  // Ctrl/Cmd+F opens search (and selects the query when it is already open).
  useEffect(() => {
    if (mode === "organize") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "f" &&
        !viewerCovered()
      ) {
        event.preventDefault();
        setSearchOpen(true);
        setSearchFocus((value) => value + 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mode]);

  // Full screen: Ctrl/Cmd+Shift+F starts it, Esc ends it, and the arrow keys turn the pages.
  useEffect(() => {
    if (mode === "organize") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (viewerCovered() || event.defaultPrevented) return;
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        onFullscreenChange(!fullscreen);
        return;
      }
      if (!fullscreen || event.ctrlKey || event.metaKey || event.altKey) return;
      if ((event.target as HTMLElement | null)?.closest("input, textarea, select, button")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onFullscreenChange(false);
        return;
      }
      const forward = event.key === " " ? !event.shiftKey : event.key !== "ArrowLeft";
      if (!["ArrowRight", "ArrowLeft", "PageDown", "PageUp", " "].includes(event.key)) return;
      event.preventDefault();
      const delta = forward && event.key !== "PageUp" ? columns : -columns;
      goToPage(Math.min(pdf.numPages, Math.max(1, currentPage + delta)));
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [columns, currentPage, fullscreen, goToPage, mode, onFullscreenChange, pdf]);

  const showBars = mode === "organize" || (!barsHidden && !fullscreen);

  return (
    <section className="viewer">
      {showBars && (
        <ViewerToolbar
          mode={mode}
          readOnlyReason={
            encrypted
              ? "this PDF is protected with a password, so it can be viewed and searched, but not changed."
              : undefined
          }
          onModeChange={(next) => void changeMode(next)}
          canUndo={actions.canUndo}
          canRedo={actions.canRedo}
          dirty={doc.dirty}
          busy={actions.busy}
          onUndo={actions.undo}
          onRedo={actions.redo}
          onExport={() => void actions.exportPdf()}
          history={
            <HistoryMenu
              doc={doc}
              busy={actions.busy}
              onJump={actions.jumpTo}
              onRemove={actions.removeStep}
            />
          }
          onPrint={() => void print()}
          onDetails={() => setDetailsOpen(true)}
          pageNumber={currentPage}
          pageCount={pdf.numPages}
          sidebarOpen={sidebar !== null}
          onToggleSidebar={() => setSidebar((value) => (value ? null : "pages"))}
          onGoToPage={goToPage}
          onRotate={rotate}
          searchOpen={searchOpen}
          onToggleSearch={() => setSearchOpen((value) => !value)}
          readingAll={readsAll}
          onReadAll={() => void readAll()}
          pageStep={columns}
          onHide={mode === "view" ? toggleBars : undefined}
        />
      )}

      {mode === "organize" ? (
        <OrganizeView
          pdf={pdf}
          doc={doc}
          actions={actions}
          aspectRatio={baseSize.width / baseSize.height}
        />
      ) : (
        <>
          {mode === "edit" && showBars && (
            <EditToolbar
              tool={tool}
              style={toolbarStyle}
              showTextFormat={showTextFormat}
              canAlign={selectedText ? selectedText.kind === "text" : tool === "text"}
              selectedShape={
                selectedShape && tool === "select"
                  ? "width" in selectedShape
                    ? "stroke"
                    : "color"
                  : null
              }
              onToolChange={changeTool}
              onStyleChange={changeToolStyle}
              onWidthPreview={setWidthPreview}
              onTextCase={changeTextCase}
              onInsertSymbol={editingStyle || selectedText ? insertSymbol : undefined}
              onInsertPicture={choosePicture}
              onInsertEquation={() => setEquation("new")}
              picture={tool === "select" ? pictureForRibbon : null}
              onPicture={askPicture}
              onHide={toggleBars}
            />
          )}
          <input
            ref={pictureInput}
            type="file"
            hidden
            accept={PICTURE_FILES}
            onChange={(event) => {
              const [file] = Array.from(event.target.files ?? []);
              event.target.value = "";
              if (file) void insertPicture(() => readAnyBrowserFile(file));
            }}
          />
          {equation && (
            <Suspense fallback={null}>
              <EquationDialog
                tex={equation === "new" ? "" : equation.tex}
                onClose={() => setEquation(null)}
                onDone={(tex, drawing) => void finishEquation(tex, drawing)}
              />
            </Suspense>
          )}
          <div className="viewer-body">
            {sidebar && !fullscreen && (
              <aside className="viewer-sidebar">
                <div className="segmented sidebar-tabs" role="radiogroup" aria-label="Sidebar">
                  {(["pages", "outline"] as const).map((value) => (
                    <button
                      key={value}
                      role="radio"
                      aria-checked={sidebar === value}
                      onClick={() => setSidebar(value)}
                    >
                      {value === "pages" ? "Pages" : "Contents"}
                    </button>
                  ))}
                </div>
                {sidebar === "outline" ? (
                  <OutlineList
                    outline={outline}
                    currentPage={currentPage}
                    onSelect={(target) => void goToTarget(target)}
                  />
                ) : (
                  <div className="thumbnail-list">
                    {pageNumbers.map((pageNumber) => (
                      <Thumbnail
                        key={pageNumber}
                        pdf={pdf}
                        pageNumber={pageNumber}
                        rotation={rotation}
                        aspectRatio={baseSize.width / baseSize.height}
                        active={pageNumber === currentPage}
                        onSelect={goToPage}
                      />
                    ))}
                  </div>
                )}
              </aside>
            )}

            <SearchBar
              pdf={pdf}
              open={searchOpen}
              focusSignal={searchFocus}
              onClose={closeSearch}
              onResults={onSearchResults}
            />
            {barsHidden && !fullscreen && (
              <button
                className="bars-handle"
                aria-label="Show the toolbar"
                aria-expanded={false}
                onClick={toggleBars}
              >
                <ChevronDown size={14} />
              </button>
            )}
            <ViewDock
              zoom={zoom}
              onZoomIn={zoomIn}
              onZoomOut={zoomOut}
              onZoomTo={zoomTo}
              onFitWidth={fitWidth}
              onFitPage={fitPage}
              returnPage={returns.at(-1)?.page ?? null}
              onReturn={goBack}
              book={book}
              fullscreen={fullscreen}
              onToggleBook={() => onBookChange(!book)}
              onToggleFullscreen={() => onFullscreenChange(!fullscreen)}
            />
            <div className={`page-scroller${book ? " is-book" : ""}`} ref={scrollRef}>
              {pageNumbers.map((pageNumber) => (
                <PageView
                  key={pageNumber}
                  pdf={pdf}
                  pageNumber={pageNumber}
                  zoom={zoom}
                  renderZoom={renderZoom}
                  rotation={rotation}
                  estimatedSize={baseSize}
                  visible={pageNumber >= range.first && pageNumber <= range.last}
                  registerElement={registerElement}
                  renderOverlay={renderOverlay}
                  highlights={highlightsByPage.get(pageNumber) ?? null}
                  onGoTo={editing ? undefined : goToTarget}
                  moved={movedByPage.get(pageNumber)}
                />
              ))}
            </div>
          </div>
        </>
      )}
      {detailsOpen && <DetailsDialog pdf={pdf} doc={doc} onClose={() => setDetailsOpen(false)} />}
      {printing && (
        <div className="modal-backdrop">
          <div className="modal installing" role="alertdialog" aria-label="Preparing to print">
            <h2>Preparing to print…</h2>
            <p>{printing.page > 0 ? `Page ${printing.page} of ${pdf.numPages}` : "One moment…"}</p>
            <button className="secondary-button" autoFocus onClick={printing.cancel}>
              Cancel
            </button>
          </div>
        </div>
      )}
      <DictionaryPopup enabled={mode === "view" || (mode === "edit" && tool === "select")} />
    </section>
  );
}
