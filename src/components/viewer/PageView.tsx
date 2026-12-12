import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { pdfjsLib } from "../../lib/pdfjs";
import type { PDFDocumentProxy } from "../../lib/pdfjs";

export interface PageSize {
  width: number;
  height: number;
}

interface PageViewProps {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  zoom: number;
  rotation: number;
  /** Size used before the page has loaded (usually page 1's size). */
  estimatedSize: PageSize;
  /** Render only while the page is near the visible area. */
  visible: boolean;
  registerElement: (pageNumber: number, element: HTMLDivElement | null) => void;
}

/**
 * One page of the continuous view. The canvas and selectable text layer exist
 * only while the page is near the viewport, which keeps memory flat for very
 * long documents.
 */
export default function PageView({
  pdf,
  pageNumber,
  zoom,
  rotation,
  estimatedSize,
  visible,
  registerElement,
}: PageViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<PageSize | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!visible) return;

    let cancelled = false;
    let renderTask: { cancel: () => void } | undefined;
    let textLayer: { cancel: () => void } | undefined;

    void (async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        const viewport = page.getViewport({
          scale: zoom,
          rotation: (page.rotate + rotation) % 360,
        });
        setSize({ width: viewport.width, height: viewport.height });

        const canvas = canvasRef.current;
        const context = canvas?.getContext("2d");
        if (!canvas || !context) return;
        const ratio = window.devicePixelRatio || 1;
        canvas.width = Math.floor(viewport.width * ratio);
        canvas.height = Math.floor(viewport.height * ratio);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const task = page.render({
          canvasContext: context,
          viewport,
          transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
        });
        renderTask = task;
        await task.promise;
        if (cancelled) return;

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
      renderTask?.cancel();
      textLayer?.cancel();
    };
  }, [pdf, pageNumber, zoom, rotation, visible]);

  const width = size?.width ?? estimatedSize.width * zoom;
  const height = size?.height ?? estimatedSize.height * zoom;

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
      {visible && <canvas ref={canvasRef} className="pdf-page-canvas" />}
      {visible && <div ref={textLayerRef} className="textLayer" />}
      {failed && <span className="pdf-page-error">This page could not be displayed.</span>}
    </div>
  );
}
