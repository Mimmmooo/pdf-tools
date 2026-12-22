import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, History, X } from "lucide-react";
import { stepTime } from "../../lib/editHistory";
import { finishTyping } from "../../lib/pendingTyping";
import type { PdfDocumentEntry } from "../../store/documentStore";

/**
 * Every step of the work on a PDF, newest first. Choosing one shows the PDF as it was then; the
 * cross (or Delete) takes a step out of the list.
 */
export default function HistoryMenu({
  doc,
  busy,
  onJump,
  onRemove,
}: {
  doc: PdfDocumentEntry;
  busy: boolean;
  onJump: (index: number) => void;
  onRemove: (index: number) => void;
}) {
  const steps = [...doc.history, doc, ...[...doc.future].reverse()].map(({ step }) => step);
  const current = doc.history.length;
  /** The step taken out may have had the focus: the list keeps it, for the arrow keys. */
  const remove = (index: number, menu: Element | null) => {
    onRemove(index);
    requestAnimationFrame(() => {
      if (menu instanceof HTMLElement && !menu.contains(document.activeElement)) menu.focus();
    });
  };
  return (
    // Not modal, so the page can be seen and scrolled while going through the steps.
    <DropdownMenu.Root modal={false} onOpenChange={(open) => open && finishTyping()}>
      <DropdownMenu.Trigger
        className="tool-button"
        aria-label="Edit history"
        disabled={steps.length < 2 || busy}
      >
        <History size={17} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="menu history-menu"
          align="end"
          sideOffset={8}
          collisionPadding={12}
        >
          <DropdownMenu.Label className="history-title">
            Edit history
            <span>
              Click a step to go back to it, or × to take it out. A new change replaces the steps
              after it.
            </span>
          </DropdownMenu.Label>
          <div className="history-steps">
            {steps
              .map((step, index) => (
                <DropdownMenu.Item
                  key={index}
                  className={`menu-item${index > current ? " is-undone" : ""}`}
                  aria-current={index === current ? "step" : undefined}
                  disabled={busy}
                  onSelect={(event) => {
                    // Stays open, to compare steps.
                    event.preventDefault();
                    onJump(index);
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== "Delete" && event.key !== "Backspace") return;
                    event.preventDefault();
                    if (steps.length > 1)
                      remove(index, event.currentTarget.closest('[role="menu"]'));
                  }}
                >
                  <Check size={14} aria-hidden="true" />
                  <span className="history-label">{step.label}</span>
                  <time>{stepTime(step.at)}</time>
                  {steps.length > 1 && (
                    <button
                      type="button"
                      className="history-remove"
                      aria-label={`Take “${step.label}” out of the history`}
                      title="Take this step out of the history"
                      tabIndex={-1}
                      disabled={busy}
                      // The step itself is not chosen.
                      onPointerDown={(event) => event.stopPropagation()}
                      onPointerUp={(event) => event.stopPropagation()}
                      onClick={(event) => {
                        event.stopPropagation();
                        event.preventDefault();
                        remove(index, event.currentTarget.closest('[role="menu"]'));
                      }}
                    >
                      <X size={13} aria-hidden="true" />
                    </button>
                  )}
                </DropdownMenu.Item>
              ))
              .reverse()}
          </div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
