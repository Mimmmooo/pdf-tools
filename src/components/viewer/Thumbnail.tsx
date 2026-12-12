import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "../../lib/pdfjs";

const THUMBNAIL_WIDTH = 120;

interface ThumbnailProps {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  rotation: number;
  aspectRatio: number;
  active: boolean;
  onSelect: (pageNumber: number) => void;
}

/** A small page preview that renders once it scrolls into the sidebar's view. */
export default function Thumbnail({
  pdf,
  pageNumber,
  rotation,
  aspectRatio,
  active,
  onSelect,
}: ThumbnailProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const element = buttonRef.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setInView(true);
      },
      { rootMargin: "400px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (active) buttonRef.current?.scrollIntoView({ block: "nearest" });
  }, [active]);

  useEffect(() => {
    if (!inView) return;
    let cancelled = false;
    let renderTask: { cancel: () => void } | undefined;

    void (async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        const baseViewport = page.getViewport({
          scale: 1,
          rotation: (page.rotate + rotation) % 360,
        });
        const viewport = page.getViewport({
          scale: (THUMBNAIL_WIDTH * 2) / baseViewport.width,
          rotation: (page.rotate + rotation) % 360,
        });
        const canvas = canvasRef.current;
        const context = canvas?.getContext("2d");
        if (!canvas || !context) return;
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        const task = page.render({ canvasContext: context, viewport });
        renderTask = task;
        await task.promise;
      } catch {
        // A thumbnail failing to render is not fatal; the page number still shows.
      }
    })();

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdf, pageNumber, rotation, inView]);

  return (
    <button
      ref={buttonRef}
      className={`thumbnail${active ? " is-active" : ""}`}
      aria-label={`Go to page ${pageNumber}`}
      aria-current={active ? "page" : undefined}
      onClick={() => onSelect(pageNumber)}
    >
      <span className="thumbnail-frame" style={{ aspectRatio }}>
        <canvas ref={canvasRef} />
      </span>
      <span className="thumbnail-label">{pageNumber}</span>
    </button>
  );
}
