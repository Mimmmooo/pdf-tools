import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import {
  CheckSquare,
  FilePlus,
  FileUp,
  FileOutput,
  RotateCcw,
  RotateCw,
  Scissors,
  Square,
  Trash2,
} from "lucide-react";
import { usePageThumbnail } from "../../hooks/usePageThumbnail";
import type { useDocumentActions } from "../../hooks/useDocumentActions";
import {
  deleteEdits,
  derivedFileName,
  isIdentity,
  moveEdits,
  rotateEdits,
} from "../../lib/pageEdits";
import { runPdfOperation } from "../../lib/pdfOperationsClient";
import type { PDFDocumentProxy } from "../../lib/pdfjs";
import { isDesktop, pickPdfPaths, readBrowserFile, readPdfPath } from "../../lib/platform";
import { formatPageRanges } from "../../lib/pdf/pdfPageRanges";
import type { PdfDocumentEntry } from "../../store/documentStore";

type Actions = ReturnType<typeof useDocumentActions>;

interface OrganizeViewProps {
  pdf: PDFDocumentProxy;
  doc: PdfDocumentEntry;
  actions: Actions;
  aspectRatio: number;
}

const pagesLabel = (pages: number[]) =>
  `${pages.length === 1 ? "Page" : "Pages"} ${formatPageRanges(pages)}`;

/** Page grid for selecting, reordering, rotating, deleting, extracting and splitting. */
export default function OrganizeView({ pdf, doc, actions, aspectRatio }: OrganizeViewProps) {
  const pageCount = pdf.numPages;
  /** With the items of Edit mode, as the pages show them. */
  const shownBytes = doc.flattened ?? doc.bytes;
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [anchor, setAnchor] = useState<number | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<number | null>(null);
  const [splitOpen, setSplitOpen] = useState(false);
  const half = Math.ceil(pageCount / 2);
  const [splitInput, setSplitInput] = useState(
    pageCount > 1 ? `1-${half}; ${half + 1}-${pageCount}` : "1",
  );
  /** Pointer drag in progress: the page being dragged and where it started. */
  const drag = useRef<{ page: number; x: number; y: number; active: boolean } | null>(null);
  const suppressClick = useRef(false);

  const selection = [...selected].filter((page) => page <= pageCount).sort((a, b) => a - b);
  const hasSelection = selection.length > 0;

  const toggle = (page: number, shiftKey: boolean) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (shiftKey && anchor !== null) {
        const [start, end] = anchor < page ? [anchor, page] : [page, anchor];
        for (let index = start; index <= end; index += 1) next.add(index);
      } else if (next.has(page)) {
        next.delete(page);
      } else {
        next.add(page);
      }
      return next;
    });
    setAnchor(page);
  };

  const applyEdits = async (label: string, edits: ReturnType<typeof deleteEdits>) => {
    if (isIdentity(edits, pageCount)) return;
    const ok = await actions.edit(label, (bytes) =>
      runPdfOperation("rearrangePages", bytes, edits),
    );
    if (ok) setSelected(new Set());
  };

  const tryEdits = (label: string, build: () => ReturnType<typeof deleteEdits>) => {
    try {
      void applyEdits(label, build());
    } catch (error) {
      void actions.runTask(() => Promise.reject(error));
    }
  };

  const extract = () =>
    void actions.runTask(async () => {
      const edits = selection.map((source) => ({ source, rotation: 0 }));
      const bytes = await runPdfOperation("rearrangePages", shownBytes, edits);
      await actions.exportBytes(
        bytes,
        derivedFileName(doc.name, `pages ${formatPageRanges(selection)}`),
      );
    });

  const split = () =>
    void actions.runTask(async () => {
      const parts = splitInput
        .split(/[;\n]/)
        .map((part) => part.trim())
        .filter(Boolean);
      const outputs = await runPdfOperation("splitByRanges", shownBytes, parts);
      for (const [index, bytes] of outputs.entries()) {
        const saved = await actions.exportBytes(
          bytes,
          derivedFileName(doc.name, `part ${index + 1}`),
        );
        if (saved === null) break;
      }
      setSplitOpen(false);
    });

  /** One blank page after the last selected page (or at the end), the size of its neighbour. */
  const insertBlank = async () => {
    const position = selection.length > 0 ? Math.max(...selection) : pageCount;
    const ok = await actions.edit("Blank page added", (bytes) =>
      runPdfOperation("insertBlankPages", bytes, position, 1),
    );
    if (ok) setSelected(new Set());
  };

  const addPdfs = async () => {
    let others: Uint8Array[] = [];
    if (isDesktop()) {
      const paths = await pickPdfPaths();
      const files = await actions.runTask(() => Promise.all(paths.map(readPdfPath)));
      others = files?.map((file) => file.bytes) ?? [];
    } else {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".pdf,application/pdf";
      input.multiple = true;
      const files = await new Promise<File[]>((resolve) => {
        input.onchange = () => resolve(Array.from(input.files ?? []));
        input.click();
      });
      const opened = await actions.runTask(() => Promise.all(files.map(readBrowserFile)));
      others = opened?.map((file) => file.bytes) ?? [];
    }
    if (others.length > 0) {
      const ok = await actions.edit("Other PDFs added", (bytes) =>
        runPdfOperation("appendPdfs", bytes, others),
      );
      if (ok) setSelected(new Set());
    }
  };

  // Reordering uses pointer events, not HTML drag-and-drop: the desktop window takes over
  // native drag-and-drop for dropping files, so HTML drag events never reach the page.
  const finishDrag = useRef<(dragged: number, before: number) => void>(() => undefined);
  finishDrag.current = (dragged, before) => {
    const moving = selected.has(dragged) ? selection : [dragged];
    tryEdits(`${pagesLabel(moving)} moved`, () =>
      moveEdits(pageCount, moving, before > pageCount ? null : before),
    );
  };

  useEffect(() => {
    /** Page to insert before (pageCount + 1 = the end), or undefined outside the grid. */
    const targetAt = (x: number, y: number): number | undefined => {
      const element = document.elementFromPoint(x, y);
      const tile = element?.closest<HTMLElement>("[data-organize-page]");
      if (tile) {
        const page = Number(tile.dataset.organizePage);
        const rect = tile.getBoundingClientRect();
        return x > rect.left + rect.width / 2 ? page + 1 : page;
      }
      return element?.closest(".organize-grid") ? Number.MAX_SAFE_INTEGER : undefined;
    };
    const clampTarget = (target: number | undefined) =>
      target === undefined ? null : Math.min(target, pageCount + 1);

    const onMove = (event: PointerEvent) => {
      const current = drag.current;
      if (!current) return;
      if (!current.active) {
        if (Math.hypot(event.clientX - current.x, event.clientY - current.y) < 6) return;
        current.active = true;
        setDragging(current.page);
      }
      setDropTarget(clampTarget(targetAt(event.clientX, event.clientY)));
    };
    const onUp = (event: PointerEvent) => {
      const current = drag.current;
      drag.current = null;
      if (!current?.active) return;
      suppressClick.current = true;
      setDragging(null);
      setDropTarget(null);
      const target = clampTarget(targetAt(event.clientX, event.clientY));
      if (target !== null) finishDrag.current(current.page, target);
    };
    const onCancel = () => {
      drag.current = null;
      setDragging(null);
      setDropTarget(null);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, [pageCount]);

  const startDrag = (page: number, event: ReactPointerEvent) => {
    if (event.button !== 0 || actions.busy) return;
    drag.current = { page, x: event.clientX, y: event.clientY, active: false };
  };

  const pages = Array.from({ length: pageCount }, (_, index) => index + 1);

  return (
    <div className="organize">
      <div className="organize-actions" role="toolbar" aria-label="Page actions">
        <button
          className="secondary-button icon-only"
          aria-label={
            hasSelection ? `Clear the selection (${selection.length} selected)` : "Select all pages"
          }
          onClick={() => setSelected(hasSelection ? new Set() : new Set(pages))}
        >
          {hasSelection ? <Square size={16} /> : <CheckSquare size={16} />}
          {hasSelection && <span className="count-badge">{selection.length}</span>}
        </button>
        <span className="organize-divider" />
        <button
          className="secondary-button icon-only"
          aria-label="Rotate selected pages left"
          disabled={!hasSelection || actions.busy}
          onClick={() =>
            tryEdits(`${pagesLabel(selection)} rotated`, () =>
              rotateEdits(pageCount, selection, -90),
            )
          }
        >
          <RotateCcw size={16} />
        </button>
        <button
          className="secondary-button icon-only"
          aria-label="Rotate selected pages right"
          disabled={!hasSelection || actions.busy}
          onClick={() =>
            tryEdits(`${pagesLabel(selection)} rotated`, () =>
              rotateEdits(pageCount, selection, 90),
            )
          }
        >
          <RotateCw size={16} />
        </button>
        <button
          className="secondary-button icon-only danger"
          aria-label="Delete selected pages"
          disabled={!hasSelection || actions.busy}
          onClick={() =>
            tryEdits(`${pagesLabel(selection)} deleted`, () => deleteEdits(pageCount, selection))
          }
        >
          <Trash2 size={16} />
        </button>
        <button
          className="secondary-button icon-only"
          aria-label="Extract selected pages to a new PDF"
          disabled={!hasSelection || actions.busy}
          onClick={extract}
        >
          <FileOutput size={16} />
        </button>
        <span className="organize-divider" />
        <button
          className="secondary-button icon-only"
          aria-label="Split into several PDFs"
          disabled={actions.busy}
          onClick={() => setSplitOpen((open) => !open)}
          aria-expanded={splitOpen}
        >
          <Scissors size={16} />
        </button>
        <button
          className="secondary-button icon-only"
          aria-label={
            selection.length > 0
              ? "Insert a blank page after the last selected page"
              : "Add a blank page at the end"
          }
          disabled={actions.busy}
          onClick={() => void insertBlank()}
        >
          <FileUp size={16} />
        </button>
        <button
          className="secondary-button icon-only"
          aria-label="Add pages from other PDFs"
          disabled={actions.busy}
          onClick={() => void addPdfs()}
        >
          <FilePlus size={16} />
        </button>
      </div>

      {splitOpen && (
        <form
          className="split-form"
          onSubmit={(event) => {
            event.preventDefault();
            split();
          }}
        >
          <label htmlFor="split-ranges">
            One file per range. Separate files with a semicolon, e.g. <code>1-3; 4-6; 7, 9</code>
          </label>
          <div className="split-row">
            <input
              id="split-ranges"
              value={splitInput}
              placeholder={`1-${Math.ceil(pageCount / 2)}; ${Math.ceil(pageCount / 2) + 1}-${pageCount}`}
              onChange={(event) => setSplitInput(event.target.value)}
            />
            <button
              className="primary-button"
              type="submit"
              disabled={actions.busy || !splitInput.trim()}
            >
              Split and save
            </button>
          </div>
        </form>
      )}

      <p className="organize-hint">
        Click to select, Shift-click to select a range, drag to reorder. Changes can be undone with
        Ctrl+Z. Your PDF file changes only when you export.
      </p>

      <div className={`organize-grid${dragging !== null ? " is-dragging" : ""}`}>
        {pages.map((page) => (
          <OrganizeTile
            key={page}
            pdf={pdf}
            pageNumber={page}
            aspectRatio={aspectRatio}
            selected={selected.has(page)}
            dragged={
              dragging !== null &&
              (dragging === page || (selected.has(dragging) && selected.has(page)))
            }
            dropBefore={dropTarget === page}
            dropAfter={page === pageCount && dropTarget === pageCount + 1}
            onToggle={(clicked, shiftKey) => {
              if (suppressClick.current) {
                suppressClick.current = false;
                return;
              }
              toggle(clicked, shiftKey);
            }}
            onPointerDown={(event) => startDrag(page, event)}
          />
        ))}
      </div>
    </div>
  );
}

interface OrganizeTileProps {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  aspectRatio: number;
  selected: boolean;
  dragged: boolean;
  dropBefore: boolean;
  dropAfter: boolean;
  onToggle: (page: number, shiftKey: boolean) => void;
  onPointerDown: (event: ReactPointerEvent) => void;
}

function OrganizeTile({
  pdf,
  pageNumber,
  aspectRatio,
  selected,
  dragged,
  dropBefore,
  dropAfter,
  onToggle,
  onPointerDown,
}: OrganizeTileProps) {
  const { elementRef, canvasRef } = usePageThumbnail<HTMLButtonElement>(pdf, pageNumber, 0, 150);
  const classes = [
    "organize-tile",
    selected && "is-selected",
    dragged && "is-dragged",
    dropBefore && "drop-before",
    dropAfter && "drop-after",
  ].filter(Boolean);

  return (
    <button
      ref={elementRef}
      className={classes.join(" ")}
      aria-pressed={selected}
      aria-label={`Page ${pageNumber}`}
      data-organize-page={pageNumber}
      onClick={(event) => onToggle(pageNumber, event.shiftKey)}
      onPointerDown={onPointerDown}
      onDragStart={(event) => event.preventDefault()}
    >
      <span className="thumbnail-frame" style={{ aspectRatio }}>
        <canvas ref={canvasRef} />
      </span>
      <span className="thumbnail-label">{pageNumber}</span>
    </button>
  );
}
