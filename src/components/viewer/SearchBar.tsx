import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import type { PDFDocumentProxy } from "../../lib/pdfjs";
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
  onOpen: () => void;
  onClose: () => void;
  /** All matches so far, and the one to show (or -1). */
  onResults: (hits: SearchHit[], active: number) => void;
}

/**
 * Floating search in the top-right corner of the viewer: a small button that fades when idle,
 * opening into a search field with a list of matches (page, line and the text around each).
 * Choosing a match goes to its page and highlights it.
 */
export default function SearchBar({
  pdf,
  open,
  focusSignal,
  onOpen,
  onClose,
  onResults,
}: SearchBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const indexes = useRef(new Map<number, PageTextIndex>());
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(-1);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [listOpen, setListOpen] = useState(true);
  // The closed button shows while the pointer moves or the page scrolls, then fades away.
  const [awake, setAwake] = useState(true);
  useEffect(() => {
    if (open) return;
    let timer = window.setTimeout(() => setAwake(false), 2500);
    const wake = () => {
      setAwake(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setAwake(false), 2500);
    };
    window.addEventListener("pointermove", wake, { passive: true });
    window.addEventListener("scroll", wake, { passive: true, capture: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("scroll", wake, { capture: true });
    };
  }, [open]);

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
            const content = await page.getTextContent();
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

  if (!open) {
    return (
      <button
        className={`search-fab${awake ? " is-awake" : ""}`}
        aria-label="Search this PDF"
        title="Search (Ctrl+F / ⌘F)"
        onClick={onOpen}
      >
        <Search size={18} />
      </button>
    );
  }

  return (
    <div
      className="search-popover"
      role="search"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div className="search-row">
        <Search size={16} aria-hidden="true" />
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
          title="Previous (Shift+Enter)"
          disabled={total === 0}
          onClick={() => step(-1)}
        >
          <ChevronUp size={16} />
        </button>
        <button
          className="tool-button"
          aria-label="Next match"
          title="Next (Enter)"
          disabled={total === 0}
          onClick={() => step(1)}
        >
          <ChevronDown size={16} />
        </button>
        <button
          className="tool-button"
          aria-label="Close search"
          title="Close (Esc)"
          onClick={onClose}
        >
          <X size={16} />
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
        <ol className="search-hits" ref={listRef}>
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
    </div>
  );
}
