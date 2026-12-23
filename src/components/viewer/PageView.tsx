import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import type { Box } from "../../lib/annotations";
import type { PdfTarget } from "../../lib/outline";
import { onPictureTextChange, pictureTextOf, readPictureText } from "../../lib/ocr/pictureText";
import { logError } from "../../lib/log";
import { pdfjsLib } from "../../lib/pdfjs";
import type { PDFDocumentProxy, PDFPageProxy } from "../../lib/pdfjs";
import { usePreferencesStore } from "../../store/preferencesStore";
import { startDragSelection } from "./dragSelection";
import PageLinks from "./PageLinks";
import { moveLayerText } from "./movedText";
import { layPictureText } from "./pictureLayer";
import type { MovedPicture } from "../../lib/movedPictures";
import { NOTHING_HIDDEN, hiddenTextOf } from "../../lib/underPictures";
import type { HiddenText } from "../../lib/underPictures";

export type PageViewport = ReturnType<PDFPageProxy["getViewport"]>;

export interface PageSize {
  width: number;
  height: number;
}

interface PageViewProps {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  /** Zoom used for the page's size on screen; follows a pinch gesture live. */
  zoom: number;
  /** Zoom the canvas is drawn at; catches up with `zoom` when a gesture pauses. */
  renderZoom: number;
  rotation: number;
  /** Size used before the page has loaded (usually page 1's size). */
  estimatedSize: PageSize;
  /** Render only while the page is near the visible area. */
  visible: boolean;
  registerElement: (pageNumber: number, element: HTMLDivElement | null) => void;
  /**
   * Content drawn over the page (Edit mode), given the page and a viewport whose units are
   * the page's CSS pixels at the current zoom.
   */
  renderOverlay?: (page: PDFPageProxy, viewport: PageViewport) => ReactNode;
  /** Search matches on this page (PDF user space); `active` is the one being shown. */
  highlights?: { boxes: Box[]; active: Box[] } | null;
  /** Makes the links of the page work, and goes to the place in the PDF that one leads to. */
  onGoTo?: (target: PdfTarget) => void;
  /** Pictures of this page moved or removed and not written into it yet: their text goes along. */
  moved?: readonly MovedPicture[];
}

const NOTHING_MOVED: readonly MovedPicture[] = [];

/**
 * One page of the continuous view. The canvas and selectable text layer exist
 * only while the page is near the viewport, which keeps memory flat for very
 * long documents.
 */
export default function PageView({
  pdf,
  pageNumber,
  zoom,
  renderZoom,
  rotation,
  estimatedSize,
  visible,
  registerElement,
  renderOverlay,
  highlights = null,
  onGoTo,
  moved = NOTHING_MOVED,
}: PageViewProps) {
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  /** The page's size at 100% zoom, once known. */
  const [size, setSize] = useState<PageSize | null>(null);
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState<PDFPageProxy | null>(null);
  const readsPictures = usePreferencesStore((state) => state.preferences.readPictures);
  /** Reading the text in this page's pictures takes long enough to say so. */
  const [reading, setReading] = useState(false);
  /** Puts the text of moved pictures where they are now, each time the text layer changes. */
  const movedRef = useRef(moved);
  movedRef.current = moved;
  const rotationRef = useRef(rotation);
  rotationRef.current = rotation;
  /** The page's text hidden under pictures painted over it, once that is known. */
  const hiddenRef = useRef<{ page: PDFPageProxy; hidden: HiddenText } | null>(null);
  const follow = (container: HTMLElement, shown: PDFPageProxy) => {
    const known = hiddenRef.current;
    const hidden = known?.page === shown ? known.hidden : NOTHING_HIDDEN;
    moveLayerText(container, shown, rotationRef.current, movedRef.current, hidden);
  };
  useEffect(() => {
    const container = textLayerRef.current;
    const known = hiddenRef.current;
    const hidden = known?.page === page ? known.hidden : NOTHING_HIDDEN;
    if (container && page) moveLayerText(container, page, rotation, moved, hidden);
  }, [moved, page, rotation]);

  // A new document (after an edit) has new page objects.
  useEffect(() => setPage(null), [pdf]);

  const viewport = useMemo(
    () => page?.getViewport({ scale: zoom, rotation: (page.rotate + rotation) % 360 }) ?? null,
    [page, zoom, rotation],
  );

  useEffect(() => {
    if (!visible) return;

    let cancelled = false;
    const wanted = new AbortController();
    const timers: number[] = [];
    let renderTask: { cancel: () => void } | undefined;
    let textLayer: { cancel: () => void } | undefined;
    let stopListening: (() => void) | undefined;

    const readPictures = async (page: PDFPageProxy, container: HTMLElement) => {
      timers.push(window.setTimeout(() => setReading(true), 700));
      try {
        const read = await readPictureText(page, wanted.signal);
        if (read && !cancelled) {
          layPictureText(container, page, read);
          follow(container, page);
        }
      } catch (error) {
        // The page itself is shown; only its pictures stay without text.
        if (!cancelled) logError(`Reading the pictures of page ${pageNumber} failed:`, error);
      } finally {
        if (!cancelled) {
          timers.forEach((timer) => window.clearTimeout(timer));
          setReading(false);
        }
      }
    };

    void (async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        setPage(page);
        const angle = (page.rotate + rotation) % 360;
        const base = page.getViewport({ scale: 1, rotation: angle });
        setSize({ width: base.width, height: base.height });
        const viewport = page.getViewport({ scale: renderZoom, rotation: angle });

        // Draw into a new canvas and swap it in when done, so the old drawing stays on screen
        // (stretched to the new size) while the sharper one renders.
        const host = canvasHostRef.current;
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d");
        if (!host || !context) return;
        canvas.className = "pdf-page-canvas";
        const ratio = window.devicePixelRatio || 1;
        canvas.width = Math.floor(viewport.width * ratio);
        canvas.height = Math.floor(viewport.height * ratio);

        const task = page.render({
          canvasContext: context,
          viewport,
          transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
        });
        renderTask = task;
        await task.promise;
        if (cancelled) return;
        host.replaceChildren(canvas);

        const container = textLayerRef.current;
        if (container) {
          container.replaceChildren();
          const layer = new pdfjsLib.TextLayer({
            textContentSource: page.streamTextContent(),
            container,
            viewport,
          });
          textLayer = layer;
          await layer.render();
          if (cancelled) return;
          follow(container, page);
          if (hiddenRef.current?.page !== page) {
            const hidden = await hiddenTextOf(page);
            if (cancelled) return;
            hiddenRef.current = { page, hidden };
            if (hidden !== NOTHING_HIDDEN) follow(container, page);
          }
          if (readsPictures) {
            // A picture read later on its own, when asked for.
            stopListening = onPictureTextChange((changed) => {
              const read = changed === page && !cancelled && pictureTextOf(page);
              if (read) {
                layPictureText(container, page, read);
                follow(container, page);
              }
            });
            const known = pictureTextOf(page);
            if (known) {
              layPictureText(container, page, known);
              follow(container, page);
            } else {
              // Pages that are only scrolled past are not read.
              timers.push(window.setTimeout(() => void readPictures(page, container), 250));
            }
          }
        }
        setFailed(false);
      } catch (error) {
        if (
          !cancelled &&
          !(error instanceof Error && error.name === "RenderingCancelledException")
        ) {
          setFailed(true);
        }
      }
    })();

    return () => {
      cancelled = true;
      stopListening?.();
      wanted.abort();
      timers.forEach((timer) => window.clearTimeout(timer));
      setReading(false);
      renderTask?.cancel();
      textLayer?.cancel();
    };
  }, [pdf, pageNumber, renderZoom, rotation, visible, readsPictures]);

  const width = (size ?? estimatedSize).width * zoom;
  const height = (size ?? estimatedSize).height * zoom;

  return (
    <div
      ref={(element) => registerElement(pageNumber, element)}
      className="pdf-page"
      data-page-number={pageNumber}
      style={
        {
          width,
          height,
          "--scale-factor": zoom,
          "--total-scale-factor": zoom,
          "--user-unit": 1,
        } as CSSProperties
      }
      aria-label={`Page ${pageNumber}`}
    >
      {visible && <div ref={canvasHostRef} className="pdf-page-canvas-host" />}
      {visible && (
        <div
          ref={textLayerRef}
          className="textLayer"
          onMouseDown={(event) => startDragSelection(event.nativeEvent)}
        />
      )}
      {visible && page && viewport && highlights && (
        <div className="search-highlights" aria-hidden="true">
          {[
            ...highlights.boxes.map((box) => ({ box, active: false })),
            ...highlights.active.map((box) => ({ box, active: true })),
          ].map(({ box, active }, index) => {
            const [x1, y1] = viewport.convertToViewportPoint(box[0], box[1]);
            const [x2, y2] = viewport.convertToViewportPoint(box[2], box[3]);
            return (
              <span
                key={index}
                className={active ? "is-active" : undefined}
                style={{
                  left: Math.min(x1, x2),
                  top: Math.min(y1, y2),
                  width: Math.abs(x2 - x1),
                  height: Math.abs(y2 - y1),
                }}
              />
            );
          })}
        </div>
      )}
      {visible && page && viewport && onGoTo && (
        <PageLinks pdf={pdf} page={page} viewport={viewport} onGoTo={onGoTo} />
      )}
      {visible && page && viewport && renderOverlay?.(page, viewport)}
      {visible && reading && (
        <span className="picture-reading" role="status">
          Reading the text in pictures…
        </span>
      )}
      {failed && <span className="pdf-page-error">This page could not be displayed.</span>}
    </div>
  );
}
