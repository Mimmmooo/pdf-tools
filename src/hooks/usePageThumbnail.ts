import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "../lib/pdfjs";

/**
 * Render a small preview of one page into a canvas once its element has
 * scrolled near the visible area. Attach `elementRef` to the item and
 * `canvasRef` to the canvas inside it.
 */
export function usePageThumbnail<T extends HTMLElement>(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  rotation: number,
  width: number,
) {
  const elementRef = useRef<T>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const element = elementRef.current;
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
    if (!inView) return;
    let cancelled = false;
    let renderTask: { cancel: () => void } | undefined;

    void (async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        const angle = (page.rotate + rotation) % 360;
        const base = page.getViewport({ scale: 1, rotation: angle });
        const viewport = page.getViewport({ scale: (width * 2) / base.width, rotation: angle });
        const canvas = canvasRef.current;
        const context = canvas?.getContext("2d");
        if (!canvas || !context) return;
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        const task = page.render({ canvasContext: context, viewport });
        renderTask = task;
        await task.promise;
      } catch {
        // A preview failing to render is not fatal; the page number still shows.
      }
    })();

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdf, pageNumber, rotation, width, inView]);

  return { elementRef, canvasRef };
}
