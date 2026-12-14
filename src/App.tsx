import { useRef, useState } from "react";
import AppHeader from "./components/AppHeader";
import ConvertPage from "./components/convert/ConvertPage";
import CreatePage from "./components/create/CreatePage";
import HomeScreen from "./components/HomeScreen";
import HoverTips from "./components/HoverTips";
import UnsavedChangesDialog from "./components/UnsavedChangesDialog";
import PdfViewer from "./components/viewer/PdfViewer";
import { usePdfOpener } from "./hooks/usePdfOpener";
import { useTheme } from "./hooks/useTheme";
import { useUnsavedChangesGuard } from "./hooks/useUnsavedChangesGuard";
import { isDesktop } from "./lib/platform";
import { selectActiveDocument, useDocumentStore } from "./store/documentStore";

export default function App() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { dark, toggleTheme } = useTheme();
  const { openFromDialog, openBrowserFiles } = usePdfOpener();
  const guard = useUnsavedChangesGuard();
  const activeDocument = useDocumentStore(selectActiveDocument);
  const error = useDocumentStore((state) => state.error);
  const busy = useDocumentStore((state) => state.busy);
  const setError = useDocumentStore((state) => state.setError);
  const addDocuments = useDocumentStore((state) => state.addDocuments);
  const [view, setView] = useState<"documents" | "convert" | "create">("documents");
  const toggleView = (next: "convert" | "create") =>
    setView((current) => (current === next ? "documents" : next));

  // The desktop app uses the native dialog so files keep their path for saving.
  const openFiles = () => {
    if (isDesktop()) void openFromDialog();
    else fileInputRef.current?.click();
  };

  return (
    <main className="app">
      <AppHeader
        dark={dark}
        onToggleTheme={toggleTheme}
        onOpen={openFiles}
        view={view}
        onConvert={() => toggleView("convert")}
        onCreate={() => toggleView("create")}
        onShowDocuments={() => setView("documents")}
        onRequestClose={guard.requestCloseDocument}
      />

      <input
        ref={fileInputRef}
        className="file-input"
        type="file"
        multiple
        accept=".pdf,application/pdf"
        aria-label="Choose PDF files"
        onChange={(event) => {
          const files = event.currentTarget.files;
          if (files) void openBrowserFiles(Array.from(files));
          event.currentTarget.value = "";
        }}
      />

      {error && (
        <div className="file-error" role="alert">
          <span>{error}</span>
          <button className="link-button" onClick={() => setError("")}>
            Dismiss
          </button>
        </div>
      )}

      {view === "convert" && (
        <ConvertPage
          activeDocument={activeDocument}
          onOpenPdfs={(files) => {
            addDocuments(files);
            setView("documents");
          }}
          onBack={() => setView("documents")}
        />
      )}

      {view === "create" && (
        <CreatePage
          activeDocument={activeDocument}
          onOpenPdfs={(files) => {
            addDocuments(files);
            setView("documents");
          }}
          onShowDocument={() => setView("documents")}
          onBack={() => setView("documents")}
        />
      )}

      {/* The viewer stays mounted while Convert or Create is open, so zoom and mode are kept. */}
      <div className="view-documents" hidden={view !== "documents"}>
        {activeDocument ? (
          <PdfViewer key={activeDocument.id} document={activeDocument} />
        ) : (
          <HomeScreen
            busy={busy}
            onOpen={openFiles}
            onConvert={() => setView("convert")}
            onCreate={() => setView("create")}
            onDropFiles={(files) => void openBrowserFiles(files)}
          />
        )}
      </div>

      {guard.prompt && (
        <UnsavedChangesDialog
          prompt={guard.prompt}
          busy={guard.saving}
          onSave={guard.save}
          onDiscard={guard.discard}
          onCancel={guard.cancel}
        />
      )}

      {!activeDocument && view === "documents" && (
        <footer>Your files never leave this computer.</footer>
      )}
      <HoverTips />
    </main>
  );
}
