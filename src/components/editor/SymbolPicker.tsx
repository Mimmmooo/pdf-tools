import { useEffect, useRef, useState } from "react";
import { Omega } from "lucide-react";
import { SYMBOL_GROUPS } from "../../lib/math/symbols";

/** Mathematical and other signs, put into the text at the cursor. */
export default function SymbolPicker({
  onInsert,
  ready,
}: {
  onInsert: (symbol: string) => void;
  /** Whether there is text to put a sign into. */
  ready: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element;
      // Clicking in the text moves the cursor there; the signs stay open for the next one.
      if (!rootRef.current?.contains(target) && !target.closest(".ann-editor")) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  return (
    <div className="symbol-picker" ref={rootRef}>
      <button
        className="tool-button"
        aria-label="Symbols and mathematical signs"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Omega size={16} />
      </button>
      {open && (
        <div className="symbol-panel" role="group" aria-label="Symbols">
          {!ready && <p className="symbol-note">Click in a text first, then choose a sign.</p>}
          {SYMBOL_GROUPS.map(({ label, symbols }) => (
            <section key={label}>
              <h3>{label}</h3>
              <div className="symbol-grid">
                {[...symbols].map((symbol) => (
                  <button key={symbol} disabled={!ready} onClick={() => onInsert(symbol)}>
                    {symbol}
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
