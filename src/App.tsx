import { useRef } from "react";
import AppHeader from "./components/AppHeader";
import HomeScreen from "./components/HomeScreen";
import PdfViewer from "./components/viewer/PdfViewer";
import { usePdfOpener } from "./hooks/usePdfOpener";
import { useTheme } from "./hooks/useTheme";
import { isDesktop } from "./lib/platform";
import { selectActiveDocument, useDocumentStore } from "./store/documentStore";

export default function App() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { dark, toggleTheme } = useTheme();
  const { openFromDialog, openBrowserFiles } = usePdfOpener();
  const activeDocument = useDocumentStore(selectActiveDocument);
  const error = useDocumentStore((state) => state.error);
  const busy = useDocumentStore((state) => state.busy);
  const setError = useDocumentStore((state) => state.setError);

  // The desktop app uses the native dialog so files keep their path for saving.
  const openFiles = () => {
    if (isDesktop()) void openFromDialog();
    else fileInputRef.current?.click();
  };

  return (
    <main className="app">
      <AppHeader dark={dark} onToggleTheme={toggleTheme} onOpen={openFiles} />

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
          onDropFiles={(files) => void openBrowserFiles(files)}
        />
      )}

      {!activeDocument && <footer>Offline-first · Private by design</footer>}
    </main>
  );
}
