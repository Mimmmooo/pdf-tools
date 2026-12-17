import { useEffect } from "react";

export interface UnsavedChangesPrompt {
  /** "quit" when the app is closing, "close" when a single tab is closing. */
  kind: "quit" | "close";
  names: string[];
}

interface UnsavedChangesDialogProps {
  prompt: UnsavedChangesPrompt;
  busy: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}

/** "Save changes?" dialog shown before closing a tab or quitting with unsaved edits. */
export default function UnsavedChangesDialog({
  prompt,
  busy,
  onSave,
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
  const title =
    prompt.kind === "close"
      ? `Save changes to “${prompt.names[0]}” before closing?`
      : single
        ? `Save changes to “${prompt.names[0]}” before quitting?`
        : `You have unsaved changes in ${prompt.names.length} documents. Save them before quitting?`;

  return (
    <div className="modal-backdrop" role="presentation">
      <div
        className="modal"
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
          <p>Your changes will be lost if you don’t save them.</p>
        </div>
        <div className="modal-actions">
          <button className="secondary-button" disabled={busy} onClick={onDiscard}>
            Don’t Save
          </button>
          <span className="modal-spacer" />
          <button className="secondary-button" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button className="primary-button compact" disabled={busy} autoFocus onClick={onSave}>
            {single ? "Save…" : "Save All…"}
          </button>
        </div>
      </div>
    </div>
  );
}
