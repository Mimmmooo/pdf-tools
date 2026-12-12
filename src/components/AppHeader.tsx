import { useState } from "react";
import { FilePlus2, FolderOpen, Moon, Sun, X } from "lucide-react";
import { useDocumentStore } from "../store/documentStore";

interface AppHeaderProps {
  dark: boolean;
  onToggleTheme: () => void;
  onOpen: () => void;
}

export default function AppHeader({ dark, onToggleTheme, onOpen }: AppHeaderProps) {
  const documents = useDocumentStore((state) => state.documents);
  const activeId = useDocumentStore((state) => state.activeId);
  const setActive = useDocumentStore((state) => state.setActive);
  const closeDocument = useDocumentStore((state) => state.closeDocument);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  return (
    <header className="app-header">
      <strong className="brand">
        <FilePlus2 size={19} /> PDF Studio
      </strong>

      <nav className="tabs" aria-label="Open documents">
        {documents.map((doc) => (
          <div key={doc.id} className={`tab${doc.id === activeId ? " is-active" : ""}`}>
            <button
              className="tab-label"
              title={doc.path ?? doc.name}
              aria-current={doc.id === activeId ? "page" : undefined}
              onClick={() => setActive(doc.id)}
            >
              {doc.dirty && <span className="dirty-dot" aria-label="Unsaved changes" />}
              {doc.name}
            </button>
            {confirmingId === doc.id ? (
              <span className="tab-confirm" role="alert">
                Discard changes?
                <button
                  onClick={() => {
                    setConfirmingId(null);
                    closeDocument(doc.id);
                  }}
                >
                  Close
                </button>
                <button onClick={() => setConfirmingId(null)}>Keep</button>
              </span>
            ) : (
              <button
                className="tab-close"
                aria-label={`Close ${doc.name}`}
                onClick={() => (doc.dirty ? setConfirmingId(doc.id) : closeDocument(doc.id))}
              >
                <X size={14} />
              </button>
            )}
          </div>
        ))}
      </nav>

      <div className="header-actions">
        {documents.length > 0 && (
          <button className="secondary-button" onClick={onOpen}>
            <FolderOpen size={16} /> Open
          </button>
        )}
        <button
          className="icon-button"
          aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
          aria-pressed={dark}
          onClick={onToggleTheme}
        >
          {dark ? <Sun /> : <Moon />}
        </button>
      </div>
    </header>
  );
}
