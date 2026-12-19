import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { BookOpenText, X } from "lucide-react";
import { dictionary } from "../../lib/dictionary/entries";
import type { Entry, Sense } from "../../lib/dictionary/entries";
import { canLookUp, lookUp } from "../../lib/dictionary/lookup";
import type { Found, LookupResult } from "../../lib/dictionary/lookup";
import { logError } from "../../lib/log";
import type { DictionaryLanguage } from "../../lib/preferences";
import { ensureWebFont } from "../../lib/systemFonts";
import { selectedTextRects } from "../../lib/textSelection";
import { usePreferencesStore } from "../../store/preferencesStore";

interface DictionaryPopupProps {
  /** Off while the mouse does something else with text, as in Edit mode. */
  enabled: boolean;
}

/** Selected text and where it is on the screen. */
interface Selected {
  text: string;
  ranges: Range[];
}

const GAP = 8;
const POPUP_WIDTH = 340;
const POPUP_HEIGHT = 360;

/** The selection on the screen: its first line and its last one. Null when scrolled away. */
function place(ranges: Range[]) {
  const rects = ranges.flatMap((range) =>
    selectedTextRects({ rangeCount: 1, getRangeAt: () => range }),
  );
  if (rects.length === 0) return null;
  const top = Math.min(...rects.map((rect) => rect.top));
  const bottom = Math.max(...rects.map((rect) => rect.bottom));
  const firstLine = rects.filter((rect) => rect.top < top + rect.height / 2);
  const left = Math.min(...firstLine.map((rect) => rect.left));
  const right = Math.max(...firstLine.map((rect) => rect.right));
  const scroller = ranges[0].startContainer.parentElement
    ?.closest(".page-scroller")
    ?.getBoundingClientRect();
  const visible = !scroller || (bottom > scroller.top && top < scroller.bottom);
  return visible ? { top, bottom, middle: (left + right) / 2, limit: scroller?.top ?? 0 } : null;
}

type Place = NonNullable<ReturnType<typeof place>>;

/**
 * A small button above text selected in the PDF. It opens a window with the meaning of the
 * word or phrase, in Bangla or English.
 */
export default function DictionaryPopup({ enabled }: DictionaryPopupProps) {
  const [selected, setSelected] = useState<Selected | null>(null);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<Place | null>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const close = () => {
    setOpen(false);
    setSelected(null);
  };

  // Show the button when the mouse or the keyboard has finished selecting.
  useEffect(() => {
    if (!enabled) {
      close();
      return;
    }
    let timer = 0;
    const inside = (target: EventTarget | null) =>
      target instanceof Node && popupRef.current?.contains(target) === true;
    const read = () => {
      const selection = window.getSelection();
      const text = selection?.toString() ?? "";
      if (!selection || selection.isCollapsed || !canLookUp(text)) return;
      if (selectedTextRects(selection).length === 0) return;
      const ranges = Array.from({ length: selection.rangeCount }, (_, index) =>
        selection.getRangeAt(index).cloneRange(),
      );
      setOpen(false);
      setSelected({ text, ranges });
    };
    const onFinish = (event: Event) => {
      if (inside(event.target)) return;
      window.clearTimeout(timer);
      // Wait for the browser to finish updating the selection.
      timer = window.setTimeout(read, 0);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.shiftKey || event.key === "Shift") onFinish(event);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!inside(event.target)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("pointerup", onFinish);
    document.addEventListener("keyup", onKeyUp);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerup", onFinish);
      document.removeEventListener("keyup", onKeyUp);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [enabled]);

  // Stay with the text while the page scrolls or the window changes.
  useLayoutEffect(() => {
    if (!selected) return;
    let frame = 0;
    const update = () => setAt(place(selected.ranges));
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", later, { capture: true, passive: true });
    window.addEventListener("resize", later);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", later, { capture: true });
      window.removeEventListener("resize", later);
    };
  }, [selected]);

  if (!selected || !at) return null;

  if (!open) {
    const above = at.top - at.limit > 44;
    return (
      <div
        ref={popupRef}
        className="dictionary-button"
        style={{
          left: Math.max(24, Math.min(window.innerWidth - 24, at.middle)),
          top: above ? at.top - GAP : at.bottom + GAP,
          transform: `translate(-50%, ${above ? "-100%" : "0"})`,
        }}
      >
        <button
          aria-label="Look up the meaning"
          data-tip="Meaning"
          // Keeps the text selected.
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => setOpen(true)}
        >
          <BookOpenText size={17} />
        </button>
      </div>
    );
  }

  const width = Math.min(POPUP_WIDTH, window.innerWidth - 2 * GAP);
  const below = window.innerHeight - at.bottom - 2 * GAP;
  const above = at.top - 2 * GAP;
  const under = below >= POPUP_HEIGHT || below >= above;
  return (
    <div
      ref={popupRef}
      className="dictionary-popup"
      role="dialog"
      aria-label="Meaning"
      style={{
        width,
        left: Math.max(GAP, Math.min(window.innerWidth - width - GAP, at.middle - width / 2)),
        maxHeight: Math.max(160, Math.min(POPUP_HEIGHT, under ? below : above)),
        ...(under ? { top: at.bottom + GAP } : { bottom: window.innerHeight - at.top + GAP }),
      }}
    >
      <Meaning text={selected.text} onClose={close} />
    </div>
  );
}

const LANGUAGES: Array<[DictionaryLanguage, label: string, name: string]> = [
  ["bn", "BN", "Meaning in Bangla"],
  ["en", "EN", "Meaning in English"],
];

function Meaning({ text, onClose }: { text: string; onClose: () => void }) {
  const language = usePreferencesStore((state) => state.preferences.dictionaryLanguage);
  const update = usePreferencesStore((state) => state.update);
  const [result, setResult] = useState<LookupResult | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void ensureWebFont("Noto Sans Bengali");
    lookUp(dictionary, text).then(
      (found) => {
        if (!cancelled) setResult(found);
      },
      (failure: unknown) => {
        logError("Dictionary lookup failed:", failure);
        if (!cancelled) setError("The dictionary could not be read.");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [text]);

  const single = result?.found.length === 1 && result.missing.length === 0;
  const first = result?.found[0];
  const pronunciation = single ? first?.entries[0].i : undefined;
  const computer = result?.found.some((found) =>
    found.entries.some((entry) => usesTranslation(entry, language, single)),
  );

  return (
    <>
      <header>
        <div className="dictionary-word">
          <strong lang={result?.language}>{result?.text ?? ""}</strong>
          {pronunciation && <span>{pronunciation}</span>}
        </div>
        <div className="segmented" role="radiogroup" aria-label="Language of the meaning">
          {LANGUAGES.map(([id, label, name]) => (
            <button
              key={id}
              role="radio"
              aria-checked={language === id}
              aria-label={name}
              onClick={() => update({ dictionaryLanguage: id })}
            >
              {label}
            </button>
          ))}
        </div>
        <button className="tool-button" aria-label="Close" onClick={onClose}>
          <X size={15} />
        </button>
      </header>
      <div className="dictionary-body" aria-live="polite">
        {error && <p className="dictionary-note">{error}</p>}
        {single && first && <FullMeaning key={text} found={first} language={language} />}
        {!single &&
          result?.found.map((found, index) => (
            <ShortMeaning key={index} found={found} language={language} />
          ))}
        {result && result.missing.length > 0 && (
          <p className="dictionary-note">
            {result.found.length === 0
              ? "No meaning found. It may be a name or a misspelled word."
              : `Not in the dictionary: ${result.missing.join(", ")}`}
          </p>
        )}
        {computer && <p className="dictionary-note">≈ Translated by a computer.</p>}
      </div>
    </>
  );
}

const inLanguage = (sense: Sense, language: DictionaryLanguage) =>
  language === "bn" ? sense.b : sense.e;

/** The meaning in this language, or else in the other one: better than nothing. */
const shownText = (sense: Sense, language: DictionaryLanguage) =>
  inLanguage(sense, language) ?? sense.e ?? sense.b;

/**
 * Whether what is shown of a meaning was translated by a computer. With meanings in both
 * languages, the Bangla one is the translation.
 */
const isTranslated = (sense: Sense, language: DictionaryLanguage) =>
  Boolean(sense.m) && (!sense.b || shownText(sense, language) === sense.b);

/** Whether what is shown of an entry includes computer translations. */
function usesTranslation(entry: Entry, language: DictionaryLanguage, full: boolean): boolean {
  // Translated meanings stay folded behind Bangla words from a dictionary.
  if (language === "bn" && entry.b?.length && !entry.m) return false;
  const senses = entry.s?.some((sense) => isTranslated(sense, language));
  return (language === "bn" && Boolean(entry.m)) || (full && Boolean(senses));
}

/** How many meanings show at first. */
const FIRST_SENSES = 3;

const RELATIONS = { part: "From", spelling: "Did you mean" };

function FullMeaning({ found, language }: { found: Found; language: DictionaryLanguage }) {
  return (
    <>
      {found.entries.map((entry) => (
        <EntryMeaning
          key={entry.k}
          entry={entry}
          language={language}
          title={
            found.relation
              ? RELATIONS[found.relation]
              : found.entries.length > 1 || entry.k !== found.text.toLowerCase()
                ? ""
                : null
          }
          wordLanguage={found.language}
        />
      ))}
    </>
  );
}

function EntryMeaning({
  entry,
  language,
  title,
  wordLanguage,
}: {
  entry: Entry;
  language: DictionaryLanguage;
  /** Put before the entry's own word; null when that is the selected text itself. */
  title: string | null;
  wordLanguage: string;
}) {
  const [all, setAll] = useState(false);
  const senses = (entry.s ?? []).filter((sense) => inLanguage(sense, language));
  const words = language === wordLanguage ? entry.y : language === "bn" ? entry.b : undefined;
  // Better the meaning in the other language than nothing.
  const other = senses.length === 0 && !words?.length;
  const list = other ? (entry.s ?? []) : senses;
  // Bangla words from a dictionary are a better answer than translated meanings.
  const best = language === "bn" && words?.length && !entry.m ? list.filter((s) => !s.m) : list;
  const shown = all ? list : best.slice(0, FIRST_SENSES);
  const similar = language === wordLanguage;
  return (
    <section className="dictionary-entry">
      {title !== null && (
        <h3>
          {title && `${title} `}
          <b lang={wordLanguage}>{entry.w ?? entry.k}</b>
        </h3>
      )}
      {!similar && words && words.length > 0 && (
        <p className="dictionary-words" lang={language}>
          {entry.m ? "≈ " : ""}
          {words.join(", ")}
        </p>
      )}
      {other && list.length > 0 && (
        <p className="dictionary-note">Only in {language === "bn" ? "English" : "Bangla"}:</p>
      )}
      <ol>
        {shown.map((sense, index) => (
          <li key={index}>
            {sense.p && <i>{sense.p}</i>}
            <span lang={other ? undefined : language}>
              {isTranslated(sense, language) ? "≈ " : ""}
              {shownText(sense, language)}
            </span>
            {sense.x && language === wordLanguage && <q lang={wordLanguage}>{sense.x}</q>}
          </li>
        ))}
      </ol>
      {similar && words && words.length > 0 && (
        <p className="dictionary-similar" lang={language}>
          = {words.join(", ")}
        </p>
      )}
      {list.length > shown.length && (
        <button className="link-button" onClick={() => setAll(true)}>
          {shown.length === 0 ? "Meanings" : `${list.length - shown.length} more`}
        </button>
      )}
    </section>
  );
}

/** One line for a word inside a longer selection. */
function ShortMeaning({ found, language }: { found: Found; language: DictionaryLanguage }) {
  const says = (item: Entry) =>
    (language === "bn" && item.b?.length) || item.s?.some((sense) => inLanguage(sense, language));
  const entry = found.entries.find(says) ?? found.entries[0];
  const sense = entry.s?.find((item) => inLanguage(item, language)) ?? entry.s?.[0];
  const words = language === "bn" && found.language === "en" ? entry.b?.slice(0, 3) : undefined;
  const meaning =
    (words?.length ? words.join(", ") : undefined) ??
    (sense ? shownText(sense, language) : undefined);
  const computer = words?.length ? entry.m : sense && isTranslated(sense, language);
  return (
    <p className="dictionary-line">
      <b lang={found.language}>{found.text}</b>{" "}
      <span>
        {computer ? "≈ " : ""}
        {meaning}
      </span>
    </p>
  );
}
