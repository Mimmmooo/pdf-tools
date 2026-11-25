import { useEffect, useRef, useState } from "react";
import type { DragEvent } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { FileCheck2, FilePlus2, Moon, Sun, Upload, X } from "lucide-react";
import { getInitialDarkMode } from "./theme";
import { isPdfFile, isPdfPath } from "./pdfFiles";

const THEME_STORAGE_KEY = "pdf-studio-theme";

export default function App() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dark, setDark] = useState(() =>
    getInitialDarkMode(
      window.localStorage.getItem(THEME_STORAGE_KEY),
      window.matchMedia("(prefers-color-scheme: dark)").matches,
    ),
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [nativeDroppedPath, setNativeDroppedPath] = useState<
    string | null
  >(null);
  const [error, setError] = useState("");
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    window.localStorage.setItem(THEME_STORAGE_KEY, dark ? "dark" : "light");
  }, [dark]);

  useEffect(() => {
    if (!isTauri()) return;

    let unlisten: (() => void) | undefined;
    let cancelled = false;

    void getCurrentWindow()
      .onDragDropEvent((event) => {
        if (event.payload.type !== "drop") return;

        const path = event.payload.paths[0];
        if (!path) return;

        if (!isPdfPath(path)) {
          setSelectedFile(null);
          setNativeDroppedPath(null);
          setError("Please choose a valid PDF file.");
          return;
        }

        setSelectedFile(null);
        setNativeDroppedPath(path);
        setError("");
      })
      .then((stopListening) => {
        if (cancelled) {
          stopListening();
        } else {
          unlisten = stopListening;
        }
      });

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const acceptFile = (file: File | undefined) => {
    if (!file) return;

    if (!isPdfFile(file.name, file.type)) {
      setSelectedFile(null);
      setNativeDroppedPath(null);
      setError("Please choose a valid PDF file.");
      return;
    }

    setSelectedFile(file);
    setNativeDroppedPath(null);
    setError("");
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    acceptFile(event.dataTransfer.files[0]);
  };

  const selectedName =
    nativeDroppedPath?.split(/[\\/]/).pop() ?? selectedFile?.name;

  return (
    <main className="app">
      <header>
        <strong className="brand">
          <FilePlus2 size={19} /> PDF Studio
        </strong>
        <button
          className="icon-button"
          aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
          aria-pressed={dark}
          onClick={() => setDark((value) => !value)}
        >
          {dark ? <Sun /> : <Moon />}
        </button>
      </header>

      <section className="home">
        <div className="symbol">
          <FilePlus2 size={30} />
        </div>
        <h1>Your PDFs, all in one place</h1>
        <p>Open a PDF to get started. Your files stay on your device.</p>

        <input
          ref={fileInputRef}
          className="file-input"
          type="file"
          accept=".pdf,application/pdf"
          aria-label="Choose a PDF file"
          onChange={(event) => {
            acceptFile(event.currentTarget.files?.[0]);
            event.currentTarget.value = "";
          }}
        />

        <div
          className={`drop-zone${isDragging ? " is-dragging" : ""}`}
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
            if (
              !(nextTarget instanceof Node) ||
              !event.currentTarget.contains(nextTarget)
            ) {
              setIsDragging(false);
            }
          }}
          onDrop={handleDrop}
        >
          <Upload size={25} />
          <strong>Drop a PDF here</strong>
          <span>or choose a file from your device</span>
          <button
            className="primary-button"
            onClick={() => fileInputRef.current?.click()}
          >
            Open PDF
          </button>
        </div>

        {error && (
          <p className="file-error" role="alert">
            {error}
          </p>
        )}

        {selectedName && (
          <div className="selected-file" aria-live="polite">
            <FileCheck2 size={21} />
            <div className="selected-file-details">
              <strong>{selectedName}</strong>
              <span>
                {selectedFile
                  ? `${(selectedFile.size / 1024 / 1024).toFixed(2)} MB · PDF selected`
                  : "PDF selected"}
              </span>
            </div>
            <button
              className="icon-button remove-file"
              aria-label="Clear selected PDF"
              onClick={() => {
                setSelectedFile(null);
                setNativeDroppedPath(null);
              }}
            >
              <X size={18} />
            </button>
          </div>
        )}
        <p className="privacy-note">
          PDF page rendering is the next step in development.
        </p>
      </section>

      <footer>Offline-first · Private by design</footer>
    </main>
  );
}
