import { useState } from "react";
import type { DragEvent } from "react";
import { CheckCircle2, Loader2, UploadCloud } from "lucide-react";

/** Shared drop area: browser drag-and-drop here, desktop drops through the drop handler. */
export function DropArea({
  title,
  hint,
  onChoose,
  onDropFiles,
  compact = false,
}: {
  title: string;
  hint: string;
  onChoose: () => void;
  onDropFiles: (files: File[]) => void;
  compact?: boolean;
}) {
  const [dragging, setDragging] = useState(false);
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const files = Array.from(event.dataTransfer.files);
    if (files.length) onDropFiles(files);
  };
  return (
    <div
      className={`tool-drop${dragging ? " is-dragging" : ""}${compact ? " is-compact" : ""}`}
      onDragEnter={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={(event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <UploadCloud size={compact ? 20 : 30} />
      <strong>{title}</strong>
      <span>{hint}</span>
      <button className="primary-button" onClick={onChoose}>
        Choose files
      </button>
    </div>
  );
}

export function StatusLine({
  busy,
  status,
  error,
}: {
  busy: boolean;
  status: string;
  error: string;
}) {
  if (!status && !error) return null;
  return (
    <p className={`tool-status${error ? " is-error" : ""}`} role="status">
      {busy ? <Loader2 size={15} className="spin" /> : error ? null : <CheckCircle2 size={15} />}
      {error || status}
    </p>
  );
}
