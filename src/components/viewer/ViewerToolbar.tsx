import { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  MoveHorizontal,
  PanelLeft,
  RotateCcw,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { formatZoom } from "../../lib/zoom";

interface ViewerToolbarProps {
  pageNumber: number;
  pageCount: number;
  zoom: number;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onGoToPage: (pageNumber: number) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onFitWidth: () => void;
  onRotate: (delta: 90 | -90) => void;
}

export default function ViewerToolbar({
  pageNumber,
  pageCount,
  zoom,
  sidebarOpen,
  onToggleSidebar,
  onGoToPage,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onFitWidth,
  onRotate,
}: ViewerToolbarProps) {
  const [pageInput, setPageInput] = useState(String(pageNumber));
  useEffect(() => setPageInput(String(pageNumber)), [pageNumber]);

  const submitPage = () => {
    const requested = Number.parseInt(pageInput, 10);
    if (Number.isInteger(requested) && requested >= 1 && requested <= pageCount) {
      onGoToPage(requested);
    } else {
      setPageInput(String(pageNumber));
    }
  };

  return (
    <div className="viewer-toolbar" role="toolbar" aria-label="Viewer controls">
      <button
        className="tool-button"
        aria-label={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
        aria-pressed={sidebarOpen}
        onClick={onToggleSidebar}
      >
        <PanelLeft size={17} />
      </button>

      <div className="toolbar-group">
        <button
          className="tool-button"
          aria-label="Previous page"
          disabled={pageNumber <= 1}
          onClick={() => onGoToPage(pageNumber - 1)}
        >
          <ChevronLeft size={17} />
        </button>
        <input
          className="page-input"
          value={pageInput}
          inputMode="numeric"
          aria-label="Page number"
          onChange={(event) => setPageInput(event.target.value)}
          onBlur={submitPage}
          onKeyDown={(event) => {
            if (event.key === "Enter") submitPage();
          }}
        />
        <span className="page-total">/ {pageCount}</span>
        <button
          className="tool-button"
          aria-label="Next page"
          disabled={pageNumber >= pageCount}
          onClick={() => onGoToPage(pageNumber + 1)}
        >
          <ChevronRight size={17} />
        </button>
      </div>

      <div className="toolbar-group">
        <button className="tool-button" aria-label="Zoom out" onClick={onZoomOut}>
          <ZoomOut size={17} />
        </button>
        <button className="zoom-label" aria-label="Reset zoom to 100%" onClick={onResetZoom}>
          {formatZoom(zoom)}
        </button>
        <button className="tool-button" aria-label="Zoom in" onClick={onZoomIn}>
          <ZoomIn size={17} />
        </button>
        <button className="tool-button" aria-label="Fit to width" onClick={onFitWidth}>
          <MoveHorizontal size={17} />
        </button>
      </div>

      <div className="toolbar-group">
        <button className="tool-button" aria-label="Rotate left" onClick={() => onRotate(-90)}>
          <RotateCcw size={17} />
        </button>
        <button className="tool-button" aria-label="Rotate right" onClick={() => onRotate(90)}>
          <RotateCw size={17} />
        </button>
      </div>
    </div>
  );
}
