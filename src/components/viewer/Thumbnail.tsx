import { useEffect } from "react";
import { usePageThumbnail } from "../../hooks/usePageThumbnail";
import type { PDFDocumentProxy } from "../../lib/pdfjs";

interface ThumbnailProps {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  rotation: number;
  aspectRatio: number;
  active: boolean;
  onSelect: (pageNumber: number) => void;
}

/** Sidebar page preview that navigates to its page. */
export default function Thumbnail({
  pdf,
  pageNumber,
  rotation,
  aspectRatio,
  active,
  onSelect,
}: ThumbnailProps) {
  const { elementRef, canvasRef } = usePageThumbnail<HTMLButtonElement>(
    pdf,
    pageNumber,
    rotation,
    120,
  );

  useEffect(() => {
    if (active) elementRef.current?.scrollIntoView({ block: "nearest" });
  }, [active, elementRef]);

  return (
    <button
      ref={elementRef}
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
