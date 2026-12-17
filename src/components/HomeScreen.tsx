import { useState } from "react";
import type { DragEvent } from "react";
import { ArrowRightLeft, FilePlus2, FileText, FolderOpen, X } from "lucide-react";
import { describeRecent } from "../lib/recentFiles";
import { usePreferencesStore } from "../store/preferencesStore";

interface HomeScreenProps {
  busy: boolean;
  onOpen: () => void;
  onConvert: () => void;
  onCreate: () => void;
  onDropFiles: (files: FileList) => void;
  onOpenRecent: (path: string) => void;
}

function RecentFiles({ busy, onOpen }: { busy: boolean; onOpen: (path: string) => void }) {
  const recentFiles = usePreferencesStore((state) => state.recentFiles);
  const removeRecent = usePreferencesStore((state) => state.removeRecent);
  if (recentFiles.length === 0) return null;
  return (
    <section className="recent" aria-label="Recent files">
      <h2>Recent</h2>
      <ul>
        {recentFiles.map((path) => {
          const { name, folder } = describeRecent(path);
          return (
            <li key={path}>
              <button className="recent-open" disabled={busy} onClick={() => onOpen(path)}>
                <FileText size={16} />
                <span className="recent-name">{name}</span>
                <span className="recent-folder">{folder}</span>
              </button>
              <button
                className="recent-remove"
                aria-label={`Remove ${name} from this list`}
                onClick={() => removeRecent(path)}
              >
                <X size={14} />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Three sheets that fan out when a file is dragged over the window. */
function PageStack() {
  return (
    <div className="page-stack" aria-hidden="true">
      <span className="sheet sheet-back" />
      <span className="sheet sheet-middle" />
      <span className="sheet sheet-front">
        <span className="sheet-line" />
        <span className="sheet-line" />
        <span className="sheet-line is-short" />
      </span>
      <svg className="stack-spark" viewBox="-120 -120 240 240">
        <path d="M0 -118 C14 -40 40 -14 118 0 C40 14 14 40 0 118 C-14 40 -40 14 -118 0 C-40 -14 -14 -40 0 -118 Z" />
      </svg>
    </div>
  );
}

export default function HomeScreen({
  busy,
  onOpen,
  onConvert,
  onCreate,
  onDropFiles,
  onOpenRecent,
}: HomeScreenProps) {
  const [isDragging, setIsDragging] = useState(false);

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (event.dataTransfer.files.length > 0) onDropFiles(event.dataTransfer.files);
  };

  return (
    <section
      className={`home${isDragging ? " is-dragging" : ""}`}
      onDragEnter={(event) => {
        event.preventDefault();
        setIsDragging(true);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(event) => {
        const nextTarget = event.relatedTarget;
        if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) {
          setIsDragging(false);
        }
      }}
      onDrop={handleDrop}
    >
      <PageStack />
      <h1>{isDragging ? "Drop to open" : "Drop a PDF anywhere"}</h1>
      <p>Read, mark up, create and convert PDFs. Everything happens on this computer.</p>
      <div className="home-actions">
        <button className="primary-button" onClick={onOpen} disabled={busy}>
          <FolderOpen size={17} /> {busy ? "Opening…" : "Open PDF"}
        </button>
        <button className="secondary-button" onClick={onCreate}>
          <FilePlus2 size={17} /> Create PDF
        </button>
        <button className="secondary-button" onClick={onConvert}>
          <ArrowRightLeft size={17} /> Convert files
        </button>
      </div>
      <RecentFiles busy={busy} onOpen={onOpenRecent} />
    </section>
  );
}
