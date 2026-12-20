import { useEffect } from "react";

export interface UnsavedChangesPrompt {
  /** "quit" when the app is closing, "close" when a single tab is closing. */
  kind: "quit" | "close";
  names: string[];
}

interface UnsavedChangesDialogProps {
  prompt: UnsavedChangesPrompt;
  /** The changes stay on this computer when they are not exported. */
  kept: boolean;
  busy: boolean;
  onExport: () => void;
  onKeep: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}

/** Shown before closing a tab or quitting with changes that are in no PDF file yet. */
export default function UnsavedChangesDialog({
  prompt,
  kept,
  busy,
  onExport,
  onKeep,
  onDiscard,
  onCancel,
}: UnsavedChangesDialogProps) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onCancel]);

  const single = prompt.names.length === 1;
  const closing = prompt.kind === "close" ? "closing" : "quitting";
  const title = single
    ? `Export “${prompt.names[0]}” before ${closing}?`
    : `${prompt.names.length} documents have changes you haven’t exported. Export them before quitting?`;

  return (
    <div className="modal-backdrop" role="presentation">
      <div
        className="modal unsaved-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="unsaved-title"
        aria-describedby="unsaved-body"
      >
        <h2 id="unsaved-title">{title}</h2>
        <div id="unsaved-body">
          {!single && (
            <ul className="modal-list">
              {prompt.names.map((name, index) => (
                <li key={`${name}-${index}`}>{name}</li>
              ))}
            </ul>
          )}
          <p>
            {kept
              ? "Your PDF file doesn’t have your latest changes yet. They are kept in PDF Studio, so you can go on later."
              : "Your changes could not be kept on this computer. They will be lost if you don’t export them."}
          </p>
        </div>
        <div className="modal-actions">
          <button className="secondary-button danger" disabled={busy} onClick={onDiscard}>
            Discard changes
          </button>
          <span className="modal-spacer" />
          <button className="secondary-button" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          {kept && (
            <button className="secondary-button" disabled={busy} onClick={onKeep}>
              {prompt.kind === "close" ? "Close" : "Quit"}
            </button>
          )}
          <button className="primary-button compact" disabled={busy} autoFocus onClick={onExport}>
            {single ? "Export…" : "Export all…"}
          </button>
        </div>
      </div>
    </div>
  );
}
