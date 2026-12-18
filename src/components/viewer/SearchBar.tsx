import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { ActualTextReader } from "../../lib/convert/actualText";
import { readTextContent } from "../../lib/convert/pdfExport";
import type { PDFDocumentProxy } from "../../lib/pdfjs";
import { clampSearchSize, loadSearchSize, saveSearchSize } from "../../lib/searchSize";
import { buildPageIndex, searchPage } from "../../lib/textSearch";
import type { PageTextIndex, SearchHit, SearchTextItem } from "../../lib/textSearch";

/** Results shown in the list; the counter still counts every match. */
const LIST_LIMIT = 300;
/** Matches collected across the document before the search stops. */
const TOTAL_LIMIT = 5000;

let measureContext: CanvasRenderingContext2D | null | undefined;
/** Text width in a typical sans-serif font, to place highlights inside proportional text. */
function measureSans(text: string): number {
  if (measureContext === undefined) {
    measureContext = document.createElement("canvas").getContext("2d");
    if (measureContext) measureContext.font = "100px Helvetica, Arial, sans-serif";
  }
  return measureContext ? measureContext.measureText(text).width : text.length;
}

interface SearchBarProps {
  pdf: PDFDocumentProxy;
  open: boolean;
  /** Increases each time Ctrl/Cmd+F is pressed, to focus and select the query again. */
  focusSignal: number;
  onClose: () => void;
  /** All matches so far, and the one to show (or -1). */
  onResults: (hits: SearchHit[], active: number) => void;
}

/**
 * Search box in the top-right corner of the viewer, opened from the toolbar or with Ctrl/Cmd+F:
 * a search field with a list of matches (page, line and the text around each).
 * Choosing a match goes to its page and highlights it.
 */
export default function SearchBar({ pdf, open, focusSignal, onClose, onResults }: SearchBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const indexes = useRef(new Map<number, PageTextIndex>());
  // The letters of complex scripts such as Bangla, read from the PDF itself when needed.
  const actualTexts = useRef<{ pdf: PDFDocumentProxy; reader: Promise<ActualTextReader> } | null>(
    null,
  );
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(-1);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [listOpen, setListOpen] = useState(true);

  // A click anywhere else puts the search away; the words stay for the next time.
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: globalThis.PointerEvent) => {
      const target = event.target as Element;
      // The toolbar's search button closes the box itself.
      if (!boxRef.current?.contains(target) && !target.closest(".search-toggle")) onClose();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open, onClose]);

  // The box hangs from the top-right corner, so it is resized from the bottom-left one.
  const [size, setSize] = useState(loadSearchSize);
  const startResize = (event: PointerEvent<HTMLElement>) => {
    event.preventDefault();
    const handle = event.currentTarget;
    const { clientX, clientY, pointerId } = event;
    const start = { width: boxRef.current?.offsetWidth ?? size.width, list: size.list };
    const listHeight = listRef.current?.offsetHeight ?? null;
    let next = size;
    const onMove = (move: globalThis.PointerEvent) => {
      next = clampSearchSize({
        width: start.width + clientX - move.clientX,
        list: listHeight === null ? start.list : listHeight + move.clientY - clientY,
      });
      setSize(next);
    };
    const onEnd = () => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onEnd);
      handle.removeEventListener("pointercancel", onEnd);
      saveSearchSize(next);
    };
    handle.setPointerCapture(pointerId);
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onEnd);
    handle.addEventListener("pointercancel", onEnd);
  };

  // Text is read once per page and document.
  useEffect(() => {
    indexes.current = new Map();
  }, [pdf]);

  useEffect(() => {
    if (!open) return;
    const input = inputRef.current;
    input?.focus();
    input?.select();
  }, [open, focusSignal]);

  // Search as the query changes, a page at a time, so long documents stay responsive.
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setHits([]);
      setActive(-1);
      setProgress(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const found: SearchHit[] = [];
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        if (cancelled) return;
        let index = indexes.current.get(pageNumber);
        if (!index) {
          try {
            const page = await pdf.getPage(pageNumber);
            if (actualTexts.current?.pdf !== pdf) {
              actualTexts.current = {
                pdf,
                reader: pdf.getData().then((data) => new ActualTextReader(data)),
              };
            }
            const reader = actualTexts.current.reader;
            const content = await readTextContent(page, pageNumber - 1, {
              page: async (index) => (await reader).page(index),
            });
            index = buildPageIndex(
              content.items.flatMap((item) => ("str" in item ? [item as SearchTextItem] : [])),
            );
          } catch {
            index = buildPageIndex([]);
          }
          indexes.current.set(pageNumber, index);
        }
        if (cancelled) return;
        found.push(
          ...searchPage(index, trimmed, pageNumber, TOTAL_LIMIT - found.length, measureSans),
        );
        if (pageNumber % 8 === 0 || pageNumber === pdf.numPages) {
          setHits([...found]);
          setProgress({ done: pageNumber, total: pdf.numPages });
        }
        if (found.length >= TOTAL_LIMIT) break;
      }
      if (cancelled) return;
      setHits(found);
      setActive(found.length ? 0 : -1);
      setProgress(null);
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, pdf, query]);

  useEffect(() => {
    onResults(open ? hits : [], open ? active : -1);
  }, [active, hits, onResults, open]);

  // Keep the chosen match visible in the list.
  useEffect(() => {
    listRef.current?.querySelector(".is-active")?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const total = hits.length;
  const step = (delta: 1 | -1) => {
    if (total === 0) return;
    setActive((current) => (current + delta + total) % total);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      step(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      step(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      step(-1);
    }
  };

  const listed = useMemo(() => hits.slice(0, LIST_LIMIT), [hits]);
  const status = progress
    ? `Searching page ${progress.done} of ${progress.total}…`
    : !query.trim()
      ? "Type to search this PDF"
      : total === 0
        ? "No matches. Scanned pages have no searchable text."
        : `${total >= TOTAL_LIMIT ? `${TOTAL_LIMIT}+` : total} ${total === 1 ? "match" : "matches"} on ${
            new Set(hits.map((hit) => hit.page)).size
          } ${new Set(hits.map((hit) => hit.page)).size === 1 ? "page" : "pages"}`;

  if (!open) return null;

  return (
    <div
      ref={boxRef}
      className="search-popover"
      role="search"
      style={{ width: size.width }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div className="search-row">
        <Search size={14} aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          value={query}
          placeholder="Search this PDF"
          aria-label="Search text in this PDF"
          spellCheck={false}
          onChange={(event) => {
            setQuery(event.target.value);
            setListOpen(true);
          }}
          onKeyDown={onKeyDown}
        />
        <span className="search-count" aria-live="polite">
          {total > 0 ? `${active + 1} / ${total >= TOTAL_LIMIT ? `${TOTAL_LIMIT}+` : total}` : ""}
        </span>
        <button
          className="tool-button"
          aria-label="Previous match"
          data-shortcut="Shift+Enter"
          disabled={total === 0}
          onClick={() => step(-1)}
        >
          <ChevronUp size={14} />
        </button>
        <button
          className="tool-button"
          aria-label="Next match"
          data-shortcut="Enter"
          disabled={total === 0}
          onClick={() => step(1)}
        >
          <ChevronDown size={14} />
        </button>
        <button
          className="tool-button"
          aria-label="Close search"
          data-shortcut="Esc"
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </div>

      <div className="search-status">
        <span>{status}</span>
        {total > 0 && (
          <button className="link-button" onClick={() => setListOpen((value) => !value)}>
            {listOpen ? "Hide list" : "Show list"}
          </button>
        )}
      </div>

      {listOpen && listed.length > 0 && (
        <ol className="search-hits" ref={listRef} style={{ maxHeight: size.list }}>
          {listed.map((hit, index) => (
            <li key={`${hit.page}-${hit.start}`}>
              <button
                className={index === active ? "is-active" : undefined}
                aria-current={index === active ? "true" : undefined}
                // Keep typing focus in the search field so Enter keeps stepping.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setActive(index)}
              >
                <span className="search-hit-where">
                  Page {hit.page} · line {hit.line}
                </span>
                <span className="search-hit-text">
                  {hit.before}
                  <mark>{hit.match}</mark>
                  {hit.after}
                </span>
              </button>
            </li>
          ))}
          {total > LIST_LIMIT && (
            <li className="search-more">
              Showing the first {LIST_LIMIT}. Use Enter to step through all {total}.
            </li>
          )}
        </ol>
      )}
      <span
        className="search-resize"
        data-tip="Drag to resize"
        aria-hidden="true"
        onPointerDown={startResize}
      />
    </div>
  );
}
