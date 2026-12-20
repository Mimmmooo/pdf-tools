import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Download, Search } from "lucide-react";
import { detectFont } from "../../lib/annotations";
import { fontLabel } from "../../lib/documentFonts";
import { looksLike, matchesFont } from "../../lib/fontNames";
import { isDesktop } from "../../lib/platform";
import { ensureWebFont, useSystemFontFamilies } from "../../lib/systemFonts";
import GoogleFontsDialog from "./GoogleFontsDialog";
import RibbonMenu from "./RibbonMenu";
import type { ToolStyle } from "./tools";

const STANDARD: Array<{ value: ToolStyle["font"]; label: string; css: string }> = [
  { value: "sans", label: "Sans serif (Helvetica)", css: "Helvetica, Arial, sans-serif" },
  { value: "serif", label: "Serif (Times)", css: "Times, 'Times New Roman', serif" },
  { value: "mono", label: "Monospace (Courier)", css: "Courier, 'Courier New', monospace" },
];

interface Choice {
  key: string;
  label: string;
  css: string;
  /** Better known fonts it looks like. */
  like: string[];
  change: Partial<ToolStyle>;
  /** A font of the app or the computer, loaded when its row comes into view. */
  family?: string;
}

const faceChoice = (family: string): Choice => ({
  key: `face:${family}`,
  label: fontLabel(family),
  css: `"${family}"`,
  like: looksLike(family),
  // The standard family stands in if the font is missing on another computer.
  change: { fontFace: family, font: detectFont(family, undefined).family },
  family,
});

/** A font, written in itself. */
function FontRow({
  choice,
  chosen,
  active,
  onChoose,
}: {
  choice: Choice;
  chosen: boolean;
  active: boolean;
  onChoose: () => void;
}) {
  const row = useRef<HTMLButtonElement>(null);
  const { family } = choice;
  useEffect(() => {
    const element = row.current;
    if (!element || !family) return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      void ensureWebFont(family);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [family]);
  useEffect(() => {
    if (active) row.current?.scrollIntoView({ block: "nearest" });
  }, [active]);
  return (
    <button
      ref={row}
      type="button"
      role="option"
      aria-selected={chosen}
      className={`font-row${active ? " is-active" : ""}`}
      onClick={onChoose}
    >
      <Check size={14} aria-hidden="true" />
      <span className="font-name" style={{ fontFamily: choice.css }}>
        {choice.label}
      </span>
      {choice.like.length > 0 && <small>like {choice.like.slice(0, 2).join(", ")}</small>}
    </button>
  );
}

function FontList({
  style,
  onChoose,
  onMore,
}: {
  style: ToolStyle;
  onChoose: (choice: Choice) => void;
  onMore: () => void;
}) {
  const menu = useSystemFontFamilies();
  const [query, setQuery] = useState("");
  const current = style.fontFace ? `face:${style.fontFace}` : `std:${style.font}`;

  const groups = useMemo(() => {
    const known = [...menu.bangla, ...menu.other];
    const own = style.fontFace && !known.includes(style.fontFace) ? [style.fontFace] : [];
    const all = [
      { label: "Font of this text", choices: own.map(faceChoice) },
      {
        label: "Standard PDF fonts",
        choices: STANDARD.map(
          ({ value, label, css }): Choice => ({
            key: `std:${value}`,
            label,
            css,
            like: [],
            change: { font: value, fontFace: null },
          }),
        ),
      },
      { label: "Bangla fonts", choices: menu.bangla.map(faceChoice) },
      { label: "All fonts", choices: menu.other.map(faceChoice) },
    ];
    return all
      .map(({ label, choices }) => ({
        label,
        choices: choices.filter((choice) =>
          matchesFont(query, [choice.label, ...choice.like, ...(query ? [label] : [])]),
        ),
      }))
      .filter(({ choices }) => choices.length > 0);
  }, [menu, query, style.fontFace]);
  const rows = groups.flatMap(({ choices }) => choices);
  const [active, setActive] = useState(() =>
    Math.max(
      0,
      rows.findIndex((choice) => choice.key === current),
    ),
  );

  return (
    <>
      <label className="font-search">
        <Search size={14} aria-hidden="true" />
        <input
          type="search"
          autoFocus
          value={query}
          placeholder="Search fonts"
          aria-label="Search fonts"
          spellCheck={false}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
            if (step) {
              event.preventDefault();
              setActive((index) => Math.max(0, Math.min(rows.length - 1, index + step)));
            } else if (event.key === "Enter" && rows[active]) {
              event.preventDefault();
              onChoose(rows[active]);
            }
          }}
        />
      </label>
      <div className="font-list" role="listbox" aria-label="Fonts">
        {groups.map(({ label, choices }) => (
          <section key={label}>
            <h3>
              {label} <span>{choices.length}</span>
            </h3>
            {choices.map((choice) => (
              <FontRow
                key={choice.key}
                choice={choice}
                chosen={choice.key === current}
                active={rows[active] === choice}
                onChoose={() => onChoose(choice)}
              />
            ))}
          </section>
        ))}
        {rows.length === 0 && <p className="font-none">No font here has this name.</p>}
      </div>
      {isDesktop() && (
        <button type="button" className="font-more" onClick={onMore}>
          <Download size={14} /> Get more fonts…
        </button>
      )}
    </>
  );
}

/** Every font the text can have, each written in itself, with a search. */
export default function FontPicker({
  style,
  onStyleChange,
}: {
  style: ToolStyle;
  onStyleChange: (style: Partial<ToolStyle>) => void;
}) {
  const [adding, setAdding] = useState(false);
  const label = style.fontFace
    ? fontLabel(style.fontFace)
    : STANDARD.find(({ value }) => value === style.font)!.label;
  const choose = (change: Partial<ToolStyle>) => {
    if (change.fontFace) void ensureWebFont(change.fontFace, style.bold, style.italic);
    onStyleChange(change);
  };
  return (
    <>
      <RibbonMenu
        label="Font"
        className="font-button"
        panelClass="font-panel"
        icon={
          <>
            <span style={{ fontFamily: style.fontFace ? `"${style.fontFace}"` : undefined }}>
              {label}
            </span>
            <ChevronDown size={13} aria-hidden="true" />
          </>
        }
      >
        {(close) => (
          <FontList
            style={style}
            onChoose={(choice) => {
              choose(choice.change);
              close();
              document.querySelector<HTMLElement>(".ann-editor")?.focus();
            }}
            onMore={() => {
              close();
              setAdding(true);
            }}
          />
        )}
      </RibbonMenu>
      {adding && (
        <GoogleFontsDialog
          onClose={() => setAdding(false)}
          onUse={(family) => {
            choose(faceChoice(family).change);
            setAdding(false);
          }}
        />
      )}
    </>
  );
}
