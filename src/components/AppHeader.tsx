import { ArrowRightLeft, FilePlus2, FolderOpen, Moon, Sun, X } from "lucide-react";
import { useDocumentStore } from "../store/documentStore";
import HelpMenu from "./HelpMenu";
import Logo from "./Logo";
import type { SettingsSection } from "./settings/sections";

interface AppHeaderProps {
  dark: boolean;
  /** Which screen is showing. */
  view: "home" | "documents" | "convert" | "create";
  onToggleTheme: () => void;
  onOpen: () => void;
  onConvert: () => void;
  onCreate: () => void;
  onShowDocuments: () => void;
  /** Show the start screen; open PDFs stay open in their tabs. */
  onHome: () => void;
  /** Close a tab; asks first when it has changes that are not exported. */
  onRequestClose: (id: string) => void;
  updateVersion: string | null;
  onOpenSettings: (section: SettingsSection) => void;
  onCheckUpdates: () => void;
}

export default function AppHeader({
  dark,
  view,
  onToggleTheme,
  onOpen,
  onConvert,
  onCreate,
  onShowDocuments,
  onHome,
  onRequestClose,
  updateVersion,
  onOpenSettings,
  onCheckUpdates,
}: AppHeaderProps) {
  const documents = useDocumentStore((state) => state.documents);
  const activeId = useDocumentStore((state) => state.activeId);
  const setActive = useDocumentStore((state) => state.setActive);

  const themeAndHelp = (
    <>
      <button
        className="icon-button"
        aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
        aria-pressed={dark}
        onClick={onToggleTheme}
      >
        {dark ? <Sun size={18} /> : <Moon size={18} />}
      </button>
      <HelpMenu
        updateVersion={updateVersion}
        onOpenSettings={onOpenSettings}
        onCheckUpdates={onCheckUpdates}
      />
    </>
  );

  // The start screen has its own Open, Create and Convert buttons.
  const home = view === "home";
  if (home && documents.length === 0) return <div className="home-corner">{themeAndHelp}</div>;

  return (
    <header className="app-header">
      <button className="brand" onClick={onHome} aria-label="Home screen">
        <Logo size={30} />
      </button>

      <nav className="tabs" aria-label="Open documents">
        {documents.map((doc) => {
          const active = doc.id === activeId && view === "documents";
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
                {doc.dirty && <span className="dirty-dot" aria-label="Changes not exported" />}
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
        {!home && (
          <>
            <button
              className={`icon-button${view === "create" ? " is-active" : ""}`}
              aria-label="Create a PDF"
              aria-pressed={view === "create"}
              onClick={onCreate}
            >
              <FilePlus2 size={18} />
            </button>
            <button
              className={`icon-button${view === "convert" ? " is-active" : ""}`}
              aria-label="Convert files"
              aria-pressed={view === "convert"}
              onClick={onConvert}
            >
              <ArrowRightLeft size={18} />
            </button>
            {documents.length > 0 && (
              <button className="icon-button" aria-label="Open a PDF" onClick={onOpen}>
                <FolderOpen size={18} />
              </button>
            )}
          </>
        )}
        {themeAndHelp}
      </div>
    </header>
  );
}
