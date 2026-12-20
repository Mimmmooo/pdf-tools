import { useEffect, useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Download, LoaderCircle, Search, X } from "lucide-react";
import { loadGoogleFonts, matchesFont } from "../../lib/fontNames";
import type { GoogleFont } from "../../lib/fontNames";
import { logError } from "../../lib/log";
import { addGoogleFont, useSystemFontFamilies } from "../../lib/systemFonts";

const FILTERS = ["All", "Bangla", "Sans serif", "Serif", "Handwriting", "Display", "Monospace"];
/** Rows shown at a time; typing finds the rest. */
const SHOWN = 120;

/** Every family of Google Fonts, the fonts of Google Docs, to add to the app one by one. */
export default function GoogleFontsDialog({
  onClose,
  onUse,
}: {
  onClose: () => void;
  onUse: (family: string) => void;
}) {
  const [fonts, setFonts] = useState<GoogleFont[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const [adding, setAdding] = useState<string | null>(null);
  const [error, setError] = useState("");
  const menu = useSystemFontFamilies();
  const here = useMemo(() => new Set([...menu.bangla, ...menu.other]), [menu]);

  useEffect(() => {
    let cancelled = false;
    loadGoogleFonts().then(
      (list) => !cancelled && setFonts(list),
      (failure: unknown) => logError("The list of fonts could not be read:", failure),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const found = fonts.filter(
    (font) =>
      (filter === "All" || (filter === "Bangla" ? font.bangla : font.kind === filter)) &&
      matchesFont(query, [font.name]),
  );

  const add = async (family: string) => {
    setAdding(family);
    setError("");
    try {
      await addGoogleFont(family);
    } catch (failure) {
      logError(`Adding the font ${family} failed:`, failure);
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setAdding(null);
    }
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="modal-backdrop">
          <Dialog.Content
            className="modal google-fonts"
            onKeyDown={(event) => event.stopPropagation()}
          >
            <header className="settings-heading">
              <Dialog.Title>Get more fonts</Dialog.Title>
              <Dialog.Close className="tool-button" aria-label="Close">
                <X size={17} />
              </Dialog.Close>
            </header>
            <Dialog.Description>
              All the fonts of Google Docs and Google Slides. A font is downloaded from Google when
              you add it, and works offline from then on.
            </Dialog.Description>
            <label className="font-search">
              <Search size={14} aria-hidden="true" />
              <input
                type="search"
                autoFocus
                value={query}
                placeholder={fonts.length ? `Search ${fonts.length} fonts` : "Search fonts"}
                aria-label="Search fonts to add"
                spellCheck={false}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <div className="font-filters" role="radiogroup" aria-label="Kind of font">
              {FILTERS.map((name) => (
                <button
                  key={name}
                  role="radio"
                  aria-checked={filter === name}
                  onClick={() => setFilter(name)}
                >
                  {name}
                </button>
              ))}
            </div>
            {error && (
              <p className="update-error" role="alert">
                {error}
              </p>
            )}
            <ul className="google-fonts-list">
              {found.slice(0, SHOWN).map(({ name, kind }) => (
                <li key={name}>
                  <span>
                    <strong>{name}</strong>
                    <small>{kind}</small>
                  </span>
                  {here.has(name) ? (
                    <button className="secondary-button" onClick={() => onUse(name)}>
                      Use
                    </button>
                  ) : (
                    <button
                      className="secondary-button"
                      aria-label={`Add ${name}`}
                      disabled={adding !== null}
                      onClick={() => void add(name)}
                    >
                      {adding === name ? (
                        <LoaderCircle size={14} className="spin" aria-hidden="true" />
                      ) : (
                        <Download size={14} aria-hidden="true" />
                      )}
                      {adding === name ? "Adding…" : "Add"}
                    </button>
                  )}
                </li>
              ))}
              {found.length > SHOWN && (
                <li className="google-fonts-more">
                  {found.length - SHOWN} more. Type part of a name to find them.
                </li>
              )}
              {fonts.length > 0 && found.length === 0 && (
                <li className="google-fonts-more">No font has this name.</li>
              )}
            </ul>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
