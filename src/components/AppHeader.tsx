import { ArrowRightLeft, FolderOpen, Moon, Sun, X } from "lucide-react";
import { useDocumentStore } from "../store/documentStore";
import Logo from "./Logo";

interface AppHeaderProps {
  dark: boolean;
  /** True while the Convert screen is showing. */
  converting: boolean;
  onToggleTheme: () => void;
  onOpen: () => void;
  onConvert: () => void;
  onShowDocuments: () => void;
  /** Close a tab; asks first when it has unsaved changes. */
  onRequestClose: (id: string) => void;
}

export default function AppHeader({
  dark,
  converting,
  onToggleTheme,
  onOpen,
  onConvert,
  onShowDocuments,
  onRequestClose,
}: AppHeaderProps) {
  const documents = useDocumentStore((state) => state.documents);
  const activeId = useDocumentStore((state) => state.activeId);
  const setActive = useDocumentStore((state) => state.setActive);

  return (
    <header className="app-header">
      <button className="brand" onClick={onShowDocuments} aria-label="PDF Studio home">
        <Logo size={30} />
        <span>PDF Studio</span>
      </button>

      <nav className="tabs" aria-label="Open documents">
        {documents.map((doc) => {
          const active = doc.id === activeId && !converting;
          return (
            <div key={doc.id} className={`tab${active ? " is-active" : ""}`}>
              <button
                className="tab-label"
                title={doc.path ?? doc.name}
                aria-current={active ? "page" : undefined}
                onClick={() => {
                  setActive(doc.id);
                  onShowDocuments();
                }}
              >
                {doc.dirty && <span className="dirty-dot" aria-label="Unsaved changes" />}
                {doc.name}
              </button>
              <button
                className="tab-close"
                aria-label={`Close ${doc.name}`}
                onClick={() => onRequestClose(doc.id)}
              >
                <X size={14} />
              </button>
            </div>
          );
        })}
      </nav>

      <div className="header-actions">
        <button
          className={`secondary-button convert-toggle${converting ? " is-active" : ""}`}
          aria-pressed={converting}
          onClick={onConvert}
        >
          <ArrowRightLeft size={16} /> Convert
        </button>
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
          {dark ? <Sun size={18} /> : <Moon size={18} />}
        </button>
      </div>
    </header>
  );
}
