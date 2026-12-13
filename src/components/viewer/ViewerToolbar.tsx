import { useEffect, useState } from "react";
import {
  Redo2,
  Save,
  Undo2,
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

export type ViewerMode = "view" | "edit" | "organize";

interface ViewerToolbarProps {
  mode: ViewerMode;
  onModeChange: (mode: ViewerMode) => void;
  canUndo: boolean;
  canRedo: boolean;
  dirty: boolean;
  busy: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSave: () => void;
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
  mode,
  onModeChange,
  canUndo,
  canRedo,
  dirty,
  busy,
  onUndo,
  onRedo,
  onSave,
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
      <div className="mode-switch" role="tablist" aria-label="Mode">
        <button role="tab" aria-selected={mode === "view"} onClick={() => onModeChange("view")}>
          View
        </button>
        <button role="tab" aria-selected={mode === "edit"} onClick={() => onModeChange("edit")}>
          Edit
        </button>
        <button
          role="tab"
          aria-selected={mode === "organize"}
          onClick={() => onModeChange("organize")}
        >
          Organize pages
        </button>
      </div>

      {mode !== "organize" && (
        <>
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
        </>
      )}

      <div className="toolbar-group toolbar-end">
        <button
          className="tool-button"
          aria-label="Undo"
          title="Undo (Ctrl+Z)"
          disabled={!canUndo || busy}
          onClick={onUndo}
        >
          <Undo2 size={17} />
        </button>
        <button
          className="tool-button"
          aria-label="Redo"
          title="Redo (Ctrl+Shift+Z)"
          disabled={!canRedo || busy}
          onClick={onRedo}
        >
          <Redo2 size={17} />
        </button>
        <button
          className={dirty ? "primary-button compact" : "secondary-button"}
          title="Save as (Ctrl+S)"
          disabled={busy}
          onClick={onSave}
        >
          <Save size={15} /> {dirty ? "Save as…" : "Save a copy"}
        </button>
      </div>
    </div>
  );
}
