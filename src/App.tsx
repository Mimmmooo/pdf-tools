import { useRef, useState } from "react";
import AppHeader from "./components/AppHeader";
import ConvertDialog from "./components/convert/ConvertDialog";
import type { ConvertTab } from "./components/convert/ConvertDialog";
import HomeScreen from "./components/HomeScreen";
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
  const [convertTab, setConvertTab] = useState<ConvertTab | null>(null);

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
        onConvert={() => setConvertTab(activeDocument ? "from" : "to")}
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

      {activeDocument ? (
        <PdfViewer key={activeDocument.id} document={activeDocument} />
      ) : (
        <HomeScreen
          busy={busy}
          onOpen={openFiles}
          onConvert={() => setConvertTab("to")}
          onDropFiles={(files) => void openBrowserFiles(files)}
        />
      )}

      {convertTab && (
        <ConvertDialog
          initialTab={convertTab}
          activeDocument={activeDocument}
          onOpenPdfs={addDocuments}
          onClose={() => setConvertTab(null)}
        />
      )}

      {guard.prompt && (
        <UnsavedChangesDialog
          prompt={guard.prompt}
          busy={guard.saving}
          onSave={guard.save}
          onDiscard={guard.discard}
          onCancel={guard.cancel}
        />
      )}

      {!activeDocument && <footer>Offline-first · Private by design</footer>}
    </main>
  );
}
