import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { ActualTextReader } from "../../lib/convert/actualText";
import { readTextContent } from "../../lib/convert/pdfExport";
import { OCR_PAGES_AT_ONCE } from "../../lib/ocr/ocr";
import { pictureSearchItems, readPictureText } from "../../lib/ocr/pictureText";
import type { PDFDocumentProxy } from "../../lib/pdfjs";
import { logError } from "../../lib/log";
import { clampSearchSize, loadSearchSize, saveSearchSize } from "../../lib/searchSize";
import { buildPageIndex, searchPage } from "../../lib/textSearch";
import { usePreferencesStore } from "../../store/preferencesStore";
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
  const readsPictures = usePreferencesStore((state) => state.preferences.readPictures);
  /** Pages whose pictures are in the index too. */
  const picturesRead = useRef(new Set<number>());
  // The letters of complex scripts such as Bangla, read from the PDF itself when needed.
  const actualTexts = useRef<{ pdf: PDFDocumentProxy; reader: Promise<ActualTextReader> } | null>(
    null,
  );
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(-1);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  /** The page whose pictures are being read, after the real text was searched. */
  const [pictures, setPictures] = useState<{ done: number; total: number } | null>(null);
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
    picturesRead.current = new Set();
  }, [pdf, readsPictures]);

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
      setPictures(null);
      return;
    }
    let cancelled = false;
    const wanted = new AbortController();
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
      if (readsPictures) await searchPictures(found);
    }, 200);

    // Text in pictures takes longer, so it comes after the rest: matches are added to the list
    // as pages are read.
    const searchPictures = async (found: SearchHit[]) => {
      let hits = found;
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        if (cancelled || hits.length >= TOTAL_LIMIT) break;
        if (picturesRead.current.has(pageNumber)) continue;
        setPictures({ done: pageNumber, total: pdf.numPages });
        try {
          // The next pages are read at the same time, as far as the engines go.
          for (let ahead = 1; ahead < OCR_PAGES_AT_ONCE; ahead += 1) {
            const next = pageNumber + ahead;
            if (next > pdf.numPages || picturesRead.current.has(next)) continue;
            void pdf
              .getPage(next)
              .then((later) => readPictureText(later, wanted.signal))
              .catch(() => undefined);
          }
          const page = await pdf.getPage(pageNumber);
          const read = await readPictureText(page, wanted.signal);
          if (cancelled || !read) return;
          picturesRead.current.add(pageNumber);
          const index = indexes.current.get(pageNumber);
          if (read.lines.length === 0 || !index) continue;
          const own = read.replacesText ? [] : index.spans.map((span) => span.item);
          const last = own.at(-1);
          const whole = buildPageIndex([
            ...own.slice(0, -1),
            ...(last ? [{ ...last, hasEOL: true }] : []),
            ...pictureSearchItems(page, read.lines),
          ]);
          indexes.current.set(pageNumber, whole);
          const matches = searchPage(whole, trimmed, pageNumber, TOTAL_LIMIT, measureSans);
          const others = hits.filter((hit) => hit.page !== pageNumber);
          if (matches.length === hits.length - others.length) continue;
          const before = hits;
          hits = [
            ...others.filter((hit) => hit.page < pageNumber),
            ...matches,
            ...others.filter((hit) => hit.page > pageNumber),
          ];
          setHits(hits);
          // The match that is shown stays the one that is shown.
          setActive((current) => {
            if (current < 0) return 0;
            const shown = before[current];
            const now = hits.findIndex(
              (hit) => hit.page === shown.page && hit.start === shown.start,
            );
            return now < 0 ? Math.min(current, hits.length - 1) : now;
          });
        } catch (error) {
          picturesRead.current.add(pageNumber);
          logError(`Searching the pictures of page ${pageNumber} failed:`, error);
        }
      }
      if (!cancelled) setPictures(null);
    };
    return () => {
      cancelled = true;
      wanted.abort();
      window.clearTimeout(timer);
    };
  }, [open, pdf, query, readsPictures]);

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
        ? pictures
          ? `Reading the pictures of page ${pictures.done} of ${pictures.total}…`
          : "No matches"
        : `${total >= TOTAL_LIMIT ? `${TOTAL_LIMIT}+` : total} ${total === 1 ? "match" : "matches"} on ${
            new Set(hits.map((hit) => hit.page)).size
          } ${new Set(hits.map((hit) => hit.page)).size === 1 ? "page" : "pages"}${
            pictures ? ` · reading pictures, page ${pictures.done} of ${pictures.total}` : ""
          }`;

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
