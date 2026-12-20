import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, History } from "lucide-react";
import { stepTime } from "../../lib/editHistory";
import { finishTyping } from "../../lib/pendingTyping";
import type { PdfDocumentEntry } from "../../store/documentStore";

/** Every step of the work on a PDF, newest first. Choosing one shows the PDF as it was then. */
export default function HistoryMenu({
  doc,
  busy,
  onJump,
}: {
  doc: PdfDocumentEntry;
  busy: boolean;
  onJump: (index: number) => void;
}) {
  const steps = [...doc.history, doc, ...[...doc.future].reverse()].map(({ step }) => step);
  const current = doc.history.length;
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
            <span>Click a step to go back to it. A new change replaces the steps after it.</span>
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
                >
                  <Check size={14} aria-hidden="true" />
                  <span className="history-label">{step.label}</span>
                  <time>{stepTime(step.at)}</time>
                </DropdownMenu.Item>
              ))
              .reverse()}
          </div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
