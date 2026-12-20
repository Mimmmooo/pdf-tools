import { useState } from "react";
import type { DragEvent } from "react";
import { ArrowRightLeft, FilePen, FilePlus2, FileText, FolderOpen, X } from "lucide-react";
import { stepTime } from "../lib/editHistory";
import { describeRecent } from "../lib/recentFiles";
import { deleteWork, openWork } from "../lib/work/keeper";
import { useDocumentStore } from "../store/documentStore";
import { usePreferencesStore } from "../store/preferencesStore";
import { useWorkStore } from "../store/workStore";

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

/** Closed PDFs with changes that are in no file yet. */
function UnfinishedWork({ busy }: { busy: boolean }) {
  const works = useWorkStore((state) => state.works);
  const documents = useDocumentStore((state) => state.documents);
  const [confirming, setConfirming] = useState<string | null>(null);
  const unfinished = works.filter(
    (work) => work.dirty && !documents.some((doc) => doc.id === work.id),
  );
  if (unfinished.length === 0) return null;
  return (
    <section className="recent" aria-label="Not exported yet">
      <h2>Not exported yet</h2>
      <ul>
        {unfinished.map((work) => (
          <li key={work.id}>
            <button className="recent-open" disabled={busy} onClick={() => void openWork(work)}>
              <FilePen size={16} />
              <span className="recent-name">{work.name}</span>
              <span className="recent-folder">{stepTime(work.changed)}</span>
            </button>
            {confirming === work.id ? (
              <button
                className="link-button danger"
                autoFocus
                onBlur={() => setConfirming(null)}
                onClick={() => deleteWork(work.id)}
              >
                Delete changes
              </button>
            ) : (
              <button
                className="recent-remove"
                aria-label={`Delete the changes to ${work.name}`}
                onClick={() => setConfirming(work.id)}
              >
                <X size={14} />
              </button>
            )}
          </li>
        ))}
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
      <UnfinishedWork busy={busy} />
      <RecentFiles busy={busy} onOpen={onOpenRecent} />
    </section>
  );
}
