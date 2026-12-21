import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  ChevronUp,
  Eye,
  Info,
  LayoutGrid,
  Redo2,
  Printer,
  SquarePen,
  Share,
  ScanText,
  Search,
  Undo2,
  ChevronLeft,
  ChevronRight,
  PanelLeft,
  RotateCcw,
  RotateCw,
} from "lucide-react";

export type ViewerMode = "view" | "edit" | "organize";

const MODES: Array<{ value: ViewerMode; label: string; icon: typeof Eye }> = [
  { value: "view", label: "View", icon: Eye },
  { value: "edit", label: "Edit", icon: SquarePen },
  { value: "organize", label: "Organize pages", icon: LayoutGrid },
];

interface ViewerToolbarProps {
  mode: ViewerMode;
  /** Why the PDF can only be viewed, when it cannot be edited. */
  readOnlyReason?: string;
  onModeChange: (mode: ViewerMode) => void;
  canUndo: boolean;
  canRedo: boolean;
  dirty: boolean;
  busy: boolean;
  onUndo: () => void;
  onRedo: () => void;
  /** The button with the steps made so far. */
  history: ReactNode;
  onExport: () => void;
  onPrint: () => void;
  onDetails: () => void;
  pageNumber: number;
  pageCount: number;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onGoToPage: (pageNumber: number) => void;
  onRotate: (delta: 90 | -90) => void;
  searchOpen: boolean;
  onToggleSearch: () => void;
  /** Reading the pictures of every page now: the button stops it. */
  readingAll: boolean;
  onReadAll: () => void;
  /** Pages to move at a time: two in the book view. */
  pageStep: number;
  /** Hides the toolbar; in Edit mode the button for it is on the ribbon. */
  onHide?: () => void;
}

/** Between groups of buttons that belong together. */
const Divider = () => <span className="format-divider" aria-hidden="true" />;

export default function ViewerToolbar({
  mode,
  readOnlyReason,
  onModeChange,
  canUndo,
  canRedo,
  dirty,
  busy,
  onUndo,
  onRedo,
  history,
  onExport,
  onPrint,
  onDetails,
  pageNumber,
  pageCount,
  sidebarOpen,
  onToggleSidebar,
  onGoToPage,
  onRotate,
  searchOpen,
  onToggleSearch,
  readingAll,
  onReadAll,
  pageStep,
  onHide,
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
        {MODES.map(({ value, label, icon: Icon }) => {
          // Kept hoverable (not `disabled`), so the tip can say why.
          const locked = value !== "view" && readOnlyReason !== undefined;
          return (
            <button
              key={value}
              role="tab"
              aria-label={label}
              aria-selected={mode === value}
              aria-disabled={locked || undefined}
              data-tip={locked ? `${label}: ${readOnlyReason}` : undefined}
              onClick={() => {
                if (!locked) onModeChange(value);
              }}
            >
              <Icon size={16} aria-hidden="true" />
            </button>
          );
        })}
      </div>

      {mode !== "organize" && (
        <>
          <Divider />
          <button
            className="tool-button"
            aria-label={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
            aria-pressed={sidebarOpen}
            onClick={onToggleSidebar}
          >
            <PanelLeft size={17} />
          </button>

          <Divider />
          <div className="toolbar-group">
            <button
              className="tool-button"
              aria-label="Previous page"
              disabled={pageNumber <= 1}
              onClick={() => onGoToPage(Math.max(1, pageNumber - pageStep))}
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
              disabled={pageNumber + pageStep > pageCount}
              onClick={() => onGoToPage(pageNumber + pageStep)}
            >
              <ChevronRight size={17} />
            </button>
          </div>

          <Divider />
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
        {mode !== "organize" && (
          <>
            <button
              className="tool-button"
              aria-label={
                readingAll
                  ? "Stop reading the pictures"
                  : "Read the text in every picture of this PDF"
              }
              aria-pressed={readingAll}
              onClick={onReadAll}
            >
              <ScanText size={17} />
            </button>
            <button
              className="tool-button search-toggle"
              aria-label="Search this PDF"
              data-shortcut="Mod+F"
              aria-pressed={searchOpen}
              onClick={onToggleSearch}
            >
              <Search size={17} />
            </button>
            <Divider />
          </>
        )}
        <button
          className="tool-button"
          aria-label="Undo"
          data-shortcut="Mod+Z"
          disabled={!canUndo || busy}
          onClick={onUndo}
        >
          <Undo2 size={17} />
        </button>
        <button
          className="tool-button"
          aria-label="Redo"
          data-shortcut="Mod+Shift+Z"
          disabled={!canRedo || busy}
          onClick={onRedo}
        >
          <Redo2 size={17} />
        </button>
        {history}
        <Divider />
        {mode !== "organize" && (
          <>
            <button
              className="tool-button"
              aria-label="Print"
              data-shortcut="Mod+P"
              disabled={busy}
              onClick={onPrint}
            >
              <Printer size={17} />
            </button>
            <button className="tool-button" aria-label="Document details" onClick={onDetails}>
              <Info size={17} />
            </button>
          </>
        )}
        <button
          className={`save-button${dirty ? " is-dirty" : ""}`}
          aria-label={dirty ? "Export as PDF… (changes not exported yet)" : "Export as PDF…"}
          data-shortcut="Mod+S"
          disabled={busy}
          onClick={onExport}
        >
          <Share size={17} />
          {dirty && <span className="save-dot" aria-hidden="true" />}
        </button>
        {onHide && (
          <button
            className="tool-button ribbon-toggle"
            aria-label="Hide the toolbar"
            onClick={onHide}
          >
            <ChevronUp size={15} />
          </button>
        )}
      </div>
    </div>
  );
}
