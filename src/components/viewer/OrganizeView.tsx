import { useState } from "react";
import type { DragEvent } from "react";
import {
  CheckSquare,
  FilePlus,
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
import { formatPageRanges } from "../../pdfPageRanges";
import type { PdfDocumentEntry } from "../../store/documentStore";

type Actions = ReturnType<typeof useDocumentActions>;

interface OrganizeViewProps {
  pdf: PDFDocumentProxy;
  doc: PdfDocumentEntry;
  actions: Actions;
  aspectRatio: number;
}

/** Page grid for selecting, reordering, rotating, deleting, extracting and splitting. */
export default function OrganizeView({ pdf, doc, actions, aspectRatio }: OrganizeViewProps) {
  const pageCount = pdf.numPages;
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [anchor, setAnchor] = useState<number | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<number | null>(null);
  const [splitOpen, setSplitOpen] = useState(false);
  const [splitInput, setSplitInput] = useState("");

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

  const applyEdits = async (edits: ReturnType<typeof deleteEdits>) => {
    if (isIdentity(edits, pageCount)) return;
    const ok = await actions.edit((bytes) => runPdfOperation("rearrangePages", bytes, edits));
    if (ok) setSelected(new Set());
  };

  const tryEdits = (build: () => ReturnType<typeof deleteEdits>) => {
    try {
      void applyEdits(build());
    } catch (error) {
      void actions.runTask(() => Promise.reject(error));
    }
  };

  const extract = () =>
    void actions.runTask(async () => {
      const edits = selection.map((source) => ({ source, rotation: 0 }));
      const bytes = await runPdfOperation("rearrangePages", doc.bytes, edits);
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
      const outputs = await runPdfOperation("splitByRanges", doc.bytes, parts);
      for (const [index, bytes] of outputs.entries()) {
        const saved = await actions.exportBytes(
          bytes,
          derivedFileName(doc.name, `part ${index + 1}`),
        );
        if (saved === null) break;
      }
      setSplitOpen(false);
    });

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
      const ok = await actions.edit((bytes) => runPdfOperation("appendPdfs", bytes, others));
      if (ok) setSelected(new Set());
    }
  };

  const onDrop = (event: DragEvent, beforePage: number | null) => {
    event.preventDefault();
    const dragged = dragging;
    setDragging(null);
    setDropTarget(null);
    if (dragged === null) return;
    const moving = selected.has(dragged) ? selection : [dragged];
    tryEdits(() => moveEdits(pageCount, moving, beforePage));
  };

  const pages = Array.from({ length: pageCount }, (_, index) => index + 1);

  return (
    <div className="organize">
      <div className="organize-actions" role="toolbar" aria-label="Page actions">
        <button
          className="secondary-button"
          onClick={() => setSelected(hasSelection ? new Set() : new Set(pages))}
        >
          {hasSelection ? <Square size={15} /> : <CheckSquare size={15} />}
          {hasSelection ? `Clear (${selection.length})` : "Select all"}
        </button>
        <span className="organize-divider" />
        <button
          className="secondary-button"
          disabled={!hasSelection || actions.busy}
          onClick={() => tryEdits(() => rotateEdits(pageCount, selection, -90))}
        >
          <RotateCcw size={15} /> Rotate left
        </button>
        <button
          className="secondary-button"
          disabled={!hasSelection || actions.busy}
          onClick={() => tryEdits(() => rotateEdits(pageCount, selection, 90))}
        >
          <RotateCw size={15} /> Rotate right
        </button>
        <button
          className="secondary-button danger"
          disabled={!hasSelection || actions.busy}
          onClick={() => tryEdits(() => deleteEdits(pageCount, selection))}
        >
          <Trash2 size={15} /> Delete
        </button>
        <button
          className="secondary-button"
          disabled={!hasSelection || actions.busy}
          onClick={extract}
        >
          <FileOutput size={15} /> Extract
        </button>
        <span className="organize-divider" />
        <button
          className="secondary-button"
          disabled={actions.busy}
          onClick={() => setSplitOpen((open) => !open)}
          aria-expanded={splitOpen}
        >
          <Scissors size={15} /> Split
        </button>
        <button className="secondary-button" disabled={actions.busy} onClick={() => void addPdfs()}>
          <FilePlus size={15} /> Add PDFs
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
        Ctrl+Z and are only written to disk when you save.
      </p>

      <div
        className="organize-grid"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          if (event.target === event.currentTarget) onDrop(event, null);
        }}
      >
        {pages.map((page) => (
          <OrganizeTile
            key={page}
            pdf={pdf}
            pageNumber={page}
            aspectRatio={aspectRatio}
            selected={selected.has(page)}
            dropBefore={dropTarget === page}
            onToggle={toggle}
            onDragStart={() => setDragging(page)}
            onDragEnd={() => {
              setDragging(null);
              setDropTarget(null);
            }}
            onDragOver={() => setDropTarget(page)}
            onDrop={(event) => onDrop(event, page)}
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
  dropBefore: boolean;
  onToggle: (page: number, shiftKey: boolean) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDragOver: () => void;
  onDrop: (event: DragEvent) => void;
}

function OrganizeTile({
  pdf,
  pageNumber,
  aspectRatio,
  selected,
  dropBefore,
  onToggle,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
}: OrganizeTileProps) {
  const { elementRef, canvasRef } = usePageThumbnail<HTMLButtonElement>(pdf, pageNumber, 0, 150);

  return (
    <button
      ref={elementRef}
      className={`organize-tile${selected ? " is-selected" : ""}${dropBefore ? " drop-before" : ""}`}
      aria-pressed={selected}
      aria-label={`Page ${pageNumber}`}
      draggable
      onClick={(event) => onToggle(pageNumber, event.shiftKey)}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", String(pageNumber));
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        onDragOver();
      }}
      onDrop={onDrop}
    >
      <span className="thumbnail-frame" style={{ aspectRatio }}>
        <canvas ref={canvasRef} />
      </span>
      <span className="thumbnail-label">{pageNumber}</span>
    </button>
  );
}
