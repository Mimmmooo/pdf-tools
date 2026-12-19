import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { Equation } from "../../lib/math/equation";
import { logError } from "../../lib/log";
import { FORMULA_GROUPS, SYMBOL_GROUPS, firstBlank } from "../../lib/math/symbols";

interface EquationDialogProps {
  /** The formula to change, or an empty text for a new one. */
  tex: string;
  onClose: () => void;
  onDone: (tex: string, equation: Equation) => void;
}

const SIGNS = SYMBOL_GROUPS.filter((group) => group.formula);

/** Build a formula from ready-made parts, or type it in LaTeX, with a live picture of it. */
export default function EquationDialog({ tex, onClose, onDone }: EquationDialogProps) {
  const [value, setValue] = useState(tex);
  const [drawn, setDrawn] = useState<{ equation: Equation | null; error: string }>({
    equation: null,
    error: "",
  });
  const fieldRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let cancelled = false;
    // MathJax is large, so it is only loaded here.
    import("../../lib/math/equation")
      .then(({ drawFormula }) => {
        if (cancelled) return;
        if (!value.trim()) {
          setDrawn({ equation: null, error: "" });
          return;
        }
        try {
          // Places still to fill in are shown as small boxes.
          setDrawn({ equation: drawFormula(value.replaceAll("□", "\\square ")), error: "" });
        } catch (error) {
          setDrawn((previous) => ({
            equation: previous.equation,
            error: error instanceof Error ? error.message : String(error),
          }));
        }
      })
      .catch((error: unknown) => {
        logError("The formula editor could not be loaded:", error);
        if (!cancelled) setDrawn({ equation: null, error: "The formula editor could not start." });
      });
    return () => {
      cancelled = true;
    };
  }, [value]);

  /** Put a part at the cursor, with the selected text in its first empty place. */
  const insert = (part: string) => {
    const field = fieldRef.current;
    const start = field?.selectionStart ?? value.length;
    const end = field?.selectionEnd ?? start;
    const selected = value.slice(start, end);
    let added = part;
    if (selected && selected !== "□" && part.includes("□")) added = part.replace("□", selected);
    // A command such as \alpha must not run into the letter after it.
    if (/\\[a-z]+$/i.test(added) && /^[a-z]/i.test(value.slice(end))) added += " ";
    setValue(value.slice(0, start) + added + value.slice(end));
    const [from, to] = firstBlank(added);
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(start + from, start + to);
    });
  };

  const nextBlank = () => {
    const field = fieldRef.current;
    if (!field) return false;
    let at = value.indexOf("□", field.selectionEnd);
    if (at < 0) at = value.indexOf("□");
    if (at < 0) return false;
    field.setSelectionRange(at, at + 1);
    return true;
  };

  const { equation, error } = drawn;
  const unfinished = value.includes("□");
  const ready = Boolean(equation) && !error && !unfinished && value.trim() !== "";
  const done = () => {
    if (ready && equation) onDone(value.trim(), equation);
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="modal-backdrop">
          <Dialog.Content
            className="modal equation-dialog"
            aria-describedby={undefined}
            // Keys pressed here must not reach the viewer's shortcuts (Delete, zoom, undo…).
            onKeyDown={(event) => event.stopPropagation()}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              fieldRef.current?.focus();
            }}
          >
            <header className="settings-heading">
              <Dialog.Title>{tex ? "Change equation" : "Insert equation"}</Dialog.Title>
              <Dialog.Close className="tool-button" aria-label="Close">
                <X size={17} />
              </Dialog.Close>
            </header>

            <div className="equation-preview" aria-live="polite">
              {equation && value.trim() ? (
                <svg
                  viewBox={`0 0 ${equation.size[0]} ${equation.size[1]}`}
                  style={{
                    width: (equation.size[0] * 26) / 1000,
                    height: (equation.size[1] * 26) / 1000,
                  }}
                  role="img"
                  aria-label="Preview"
                  className={error ? "is-outdated" : undefined}
                >
                  <path d={equation.path} transform={`matrix(1 0 0 -1 0 ${equation.size[1]})`} />
                </svg>
              ) : (
                <span>The equation appears here</span>
              )}
            </div>

            <textarea
              ref={fieldRef}
              className="equation-field"
              aria-label="Equation in LaTeX"
              placeholder="Choose a part below, or type LaTeX such as x = \frac{-b \pm \sqrt{b^2-4ac}}{2a}"
              spellCheck={false}
              rows={3}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Tab" && !event.shiftKey && nextBlank()) event.preventDefault();
                else if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  done();
                }
              }}
            />
            <p className={`equation-status${error ? " is-error" : ""}`} role="status">
              {error ||
                (unfinished
                  ? "Fill in the □ places. Tab moves to the next one."
                  : "Enter inserts the equation, Shift+Enter starts a new line.")}
            </p>

            <div
              className="equation-parts"
              // Keep the cursor in the formula while parts are added.
              onMouseDown={(event) => event.preventDefault()}
            >
              {FORMULA_GROUPS.map((group) => (
                <section key={group.label}>
                  <h3>{group.label}</h3>
                  <div className="formula-grid">
                    {group.parts.map((part) => (
                      <button
                        key={part.name}
                        type="button"
                        aria-label={part.name}
                        onClick={() => insert(part.tex)}
                      >
                        {part.label}
                      </button>
                    ))}
                  </div>
                </section>
              ))}
              {SIGNS.map((group) => (
                <section key={group.label}>
                  <h3>{group.label}</h3>
                  <div className="symbol-grid">
                    {[...(group.formula ?? "")].map((symbol) => (
                      <button key={symbol} type="button" onClick={() => insert(symbol)}>
                        {symbol}
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </div>

            <div className="modal-actions">
              <span className="modal-spacer" />
              <button className="secondary-button" onClick={onClose}>
                Cancel
              </button>
              <button className="primary-button compact" disabled={!ready} onClick={done}>
                {tex ? "Update" : "Insert"}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
