import { Omega } from "lucide-react";
import { SYMBOL_GROUPS } from "../../lib/math/symbols";
import RibbonMenu from "./RibbonMenu";

/** Mathematical and other signs, put into the text at the cursor. */
export default function SymbolPicker({
  onInsert,
  ready,
}: {
  onInsert: (symbol: string) => void;
  /** Whether there is text to put a sign into. */
  ready: boolean;
}) {
  return (
    <RibbonMenu
      label="Symbols and mathematical signs"
      icon={<Omega size={16} />}
      panelClass="symbol-panel"
    >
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
    </RibbonMenu>
  );
}
