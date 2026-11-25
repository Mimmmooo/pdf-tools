import { useCallback, useEffect, useRef, useState } from "react";
import type { DragEvent } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { readFile } from "@tauri-apps/plugin-fs";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  FilePlus2,
  FolderOpen,
  Home,
  Clock3,
  Scissors,
  PencilRuler,
  FileOutput,
  ShieldCheck,
  ScanText,
  Settings,
  Search,
  Moon,
  RotateCw,
  Sun,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { getInitialDarkMode } from "./theme";
import { isPdfFile, isPdfPath } from "./pdfFiles";

const THEME_STORAGE_KEY = "pdf-studio-theme";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export default function App() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [dark, setDark] = useState(() =>
    getInitialDarkMode(
      window.localStorage.getItem(THEME_STORAGE_KEY),
      window.matchMedia("(prefers-color-scheme: dark)").matches,
    ),
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [nativeDroppedPath, setNativeDroppedPath] = useState<string | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [error, setError] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1.35);
  const [rotation, setRotation] = useState(0);
  const [activeSection, setActiveSection] = useState("Home");
  const [toolSearch, setToolSearch] = useState("");

  const handleToolSearchKeyDown = (key: string) => {
    if (key === "Escape") {
      setToolSearch("");
      return;
    }
    if (key !== "Enter") return;

    const query = toolSearch.trim().toLowerCase();
    const sections = [
      { label: "home", section: "Home" },
      { label: "recent", section: "Recent" },
      { label: "organize", section: "Organize" },
      { label: "pages", section: "Organize" },
      { label: "edit", section: "Edit" },
      { label: "annotate", section: "Edit" },
      { label: "convert", section: "Convert" },
      { label: "security", section: "Security" },
      { label: "protect", section: "Security" },
      { label: "ocr", section: "OCR" },
      { label: "scan", section: "OCR" },
    ];
    const match = sections.find((item) => item.label.includes(query));
    if (match) {
      setActiveSection(match.section);
      setToolSearch("");
    }
  };

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    window.localStorage.setItem(THEME_STORAGE_KEY, dark ? "dark" : "light");
  }, [dark]);

  const openNativePdf = useCallback(async (path: string) => {
    setIsLoading(true);
    setError("");
    setSelectedFile(null);
    setNativeDroppedPath(path);
    setPdfBytes(null);
    setPageCount(0);
    setCurrentPage(1);
    setZoom(1.35);
    setRotation(0);

    try {
      const bytes = await readFile(path);
      setPdfBytes(bytes);
    } catch (cause) {
      setNativeDroppedPath(null);
      setError(
        cause instanceof Error ? cause.message : "Could not read the dropped PDF.",
      );
      setIsLoading(false);
    }
  }, []);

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
          setPdfBytes(null);
          setError("Please choose a valid PDF file.");
          return;
        }

        void openNativePdf(path);
      })
      .then((stopListening) => {
        if (cancelled) {
          stopListening();
        } else {
          unlisten = stopListening;
        }
      });

    return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <span className="brand-mark">
            <FilePlus2 size={19} />
          </span>
          <span>
            <strong>PDF Studio</strong>
            <small>Workspace</small>
          </span>
        </div>
        <button
          className="sidebar-open"
          onClick={() => fileInputRef.current?.click()}
        >
          <FolderOpen size={17} />
          Open PDF
        </button>
        <nav className="side-nav" aria-label="Main navigation">
          <span className="nav-label">WORKSPACE</span>
          <button
            className={activeSection === "Home" ? "nav-item active" : "nav-item"}
            onClick={() => setActiveSection("Home")}
          >
            <Home size={17} />
            Home
          </button>
          <button
            className={activeSection === "Recent" ? "nav-item active" : "nav-item"}
            onClick={() => setActiveSection("Recent")}
          >
            <Clock3 size={17} />
            Recent files
          </button>
          <span className="nav-label">PDF TOOLS</span>
          <button
            className={activeSection === "Organize" ? "nav-item active" : "nav-item"}
            onClick={() => setActiveSection("Organize")}
          >
            <Scissors size={17} />
            Organize pages
          </button>
          <button
            className={activeSection === "Edit" ? "nav-item active" : "nav-item"}
            onClick={() => setActiveSection("Edit")}
          >
            <PencilRuler size={17} />
            Edit & annotate
          </button>
          <button
            className={activeSection === "Convert" ? "nav-item active" : "nav-item"}
            onClick={() => setActiveSection("Convert")}
          >
            <FileOutput size={17} />
            Convert PDF
          </button>
          <button
            className={activeSection === "Security" ? "nav-item active" : "nav-item"}
            onClick={() => setActiveSection("Security")}
          >
            <ShieldCheck size={17} />
            Security
          </button>
          <button
            className={activeSection === "OCR" ? "nav-item active" : "nav-item"}
            onClick={() => setActiveSection("OCR")}
          >
            <ScanText size={17} />
            OCR & scan
          </button>
        </nav>
        <div className="sidebar-bottom">
          <button
            className="nav-item"
            onClick={() => setDark((value) => !value)}
          >
            {dark ? <Sun size={17} /> : <Moon size={17} />}
            {dark ? "Light appearance" : "Dark appearance"}
          </button>
          <div className="offline-card">
            <span className="status-dot" />
            <span>
              <strong>Works offline</strong>
              <small>Your files stay on this device</small>
            </span>
          </div>
        </div>
      </aside>

      <section className="main-column">
        <header className="topbar">
          <div className="breadcrumb">
            <span>Workspace</span>
            <span className="breadcrumb-divider">/</span>
            <strong>{activeSection}</strong>
          </div>
          <div className="topbar-actions">
            <label className="search-shell">
              <Search size={16} />
              <input
                aria-label="Search tools and sections"
                placeholder="Search tools"
                value={toolSearch}
                onChange={(event) => setToolSearch(event.currentTarget.value)}
                onKeyDown={(event) => handleToolSearchKeyDown(event.key)}
              />
              <kbd>⌘ K</kbd>
            </label>
            <button
              className="icon-button settings-button"
              aria-label="Toggle appearance"
              onClick={() => setDark((value) => !value)}
            >
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
          </div>
        </header>

        <input
          ref={fileInputRef}
          className="file-input"
          type="file"
          accept=".pdf,application/pdf"
          aria-label="Choose a PDF file"
          onChange={(event) => {
            void acceptFile(event.currentTarget.files?.[0]);
            event.currentTarget.value = "";
          }}
        />

        <div className="workspace-content">
          {activeSection === "Home" ? (
            <>
              {!pdfBytes ? (
                <div className="welcome-layout">
                  <div className="welcome-copy">
                    <span className="eyebrow">YOUR DOCUMENT WORKSPACE</span>
                    <h1>
                      Everything you need
                      <br />
                      to work with PDFs.
                    </h1>
                    <p>
                      Open a document to read, organize, edit and manage your
                      files—all in one private workspace.
                    </p>
                    <button
                      className="primary-button welcome-open"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <FolderOpen size={17} />
                      Open a PDF
                    </button>
                    <span className="local-note">
                      <ShieldCheck size={14} />
                      Local files. No uploads. No account required.
                    </span>
                  </div>
                  <div className="welcome-art" aria-hidden="true">
                    <div className="art-back-page"></div>
                    <div className="art-front-page">
                      <div className="art-pdf-icon">PDF</div>
                      <i></i>
                      <i></i>
                      <i></i>
                      <i></i>
                      <div className="art-chart">
                        <b></b>
                        <b></b>
                        <b></b>
                        <b></b>
                        <b></b>
                      </div>
                    </div>
                    <div className="art-float-chip">
                      <FileCheck2 size={16} />
                      Ready when you are
                    </div>
                  </div>
                  <div className="quick-tools">
                    <div className="section-heading">
                      <div>
                        <span className="eyebrow">GET STARTED</span>
                        <h2>Popular tools</h2>
                      </div>
                      <span className="muted-label">
                        More tools are being added
                      </span>
                    </div>
                    <div className="quick-tool-grid">
                      <button
                        className="quick-tool"
                        onClick={() => setActiveSection("Organize")}
                      >
                        <span className="tool-icon violet">
                          <Scissors size={19} />
                        </span>
                        <strong>Organize pages</strong>
                        <small>Reorder, rotate and extract</small>
                      </button>
                      <button
                        className="quick-tool"
                        onClick={() => setActiveSection("Edit")}
                      >
                        <span className="tool-icon blue">
                          <PencilRuler size={19} />
                        </span>
                        <strong>Edit & annotate</strong>
                        <small>Markup and add notes</small>
                      </button>
                      <button
                        className="quick-tool"
                        onClick={() => setActiveSection("Convert")}
                      >
                        <span className="tool-icon orange">
                          <FileOutput size={19} />
                        </span>
                        <strong>Convert files</strong>
                        <small>PDF and image formats</small>
                      </button>
                      <button
                        className="quick-tool"
                        onClick={() => setActiveSection("Security")}
                      >
                        <span className="tool-icon green">
                          <ShieldCheck size={19} />
                        </span>
                        <strong>Protect PDF</strong>
                        <small>Privacy and document security</small>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="pdf-viewer">
                  <div className="document-heading">
                    <div className="document-title">
                      <FileCheck2 size={18} />
                      <div>
                        <strong>{selectedName}</strong>
                        <small>PDF document · {pageCount} pages</small>
                      </div>
                    </div>
                    <button
                      className="icon-button"
                      aria-label="Close PDF"
                      onClick={clearPdf}
                    >
                      <X size={18} />
                    </button>
                  </div>
                  <div className="viewer-toolbar">
                    <div className="page-controls">
                      <button
                        className="icon-button compact-button"
                        aria-label="Previous page"
                        disabled={currentPage <= 1 || isLoading}
                        onClick={() =>
                          setCurrentPage((page) => Math.max(1, page - 1))
                        }
                      >
                        <ChevronLeft size={16} />
                      </button>
                      <span className="page-indicator">
                        {currentPage} <i>/</i> {pageCount}
                      </span>
                      <button
                        className="icon-button compact-button"
                        aria-label="Next page"
                        disabled={currentPage >= pageCount || isLoading}
                        onClick={() =>
                          setCurrentPage((page) => Math.min(pageCount, page + 1))
                        }
                      >
                        <ChevronRight size={16} />
                      </button>
                    </div>
                    <div className="zoom-controls">
                      <button
                        className="icon-button compact-button"
                        aria-label="Zoom out"
                        disabled={zoom <= 0.5 || isLoading}
                        onClick={() =>
                          setZoom((value) =>
                            Math.max(0.5, Number((value - 0.25).toFixed(2))),
                          )
                        }
                      >
                        <ZoomOut size={16} />
                      </button>
                      <span className="zoom-indicator">
                        {Math.round((zoom / 1.35) * 100)}%
                      </span>
                      <button
                        className="icon-button compact-button"
                        aria-label="Zoom in"
                        disabled={zoom >= 3 || isLoading}
                        onClick={() =>
                          setZoom((value) =>
                            Math.min(3, Number((value + 0.25).toFixed(2))),
                          )
                        }
                      >
                        <ZoomIn size={16} />
                      </button>
                      <button
                        className="icon-button compact-button"
                        aria-label="Rotate page"
                        disabled={isLoading}
                        onClick={() =>
                          setRotation((value) => (value + 90) % 360)
                        }
                      >
                        <RotateCw size={16} />
                      </button>
                    </div>
                  </div>
                  <div className="page-stage">
                    <canvas
                      ref={canvasRef}
                      aria-label={`PDF page ${currentPage}`}
                    />
                  </div>
                </div>
              )}
              {error && (
                <p className="file-error" role="alert">
                  {error}
                </p>
              )}
              {isLoading && (
                <p className="loading-status" role="status">
                  Opening PDF…
                </p>
              )}
              {!pdfBytes && (
                <div
                  className="drop-hint"
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={handleDrop}
                >
                  <Upload size={15} />
                  You can also drag and drop a PDF anywhere here
                </div>
              )}
            </>
          ) : (
            <div className="coming-soon-panel">
              <span className="tool-icon blue">
                <Settings size={22} />
              </span>
              <span className="eyebrow">PDF STUDIO WORKSPACE</span>
              <h1>{activeSection}</h1>
              <p>
                This workspace is being built. Its tools will be added with
                local processing, clear controls and undo-safe workflows.
              </p>
              <button
                className="secondary-button"
                onClick={() => setActiveSection("Home")}
              >
                <Home size={16} />
                Back to Home
              </button>
            </div>
          )}
        </div>

        <footer className="statusbar">
          <span>
            <span className="status-dot" />
            All files processed locally
          </span>
          <span>PDF Studio · Offline-first</span>
        </footer>
      </section>
    </main>
  );rt { useCallback, useEffect, useRef, useState } from "react";
import type { DragEvent } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { readFile } from "@tauri-apps/plugin-fs";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  FilePlus2,
  FolderOpen,
  Home,
  Clock3,
  Scissors,
  PencilRuler,
  FileOutput,
  ShieldCheck,
  ScanText,
  Settings,
  Search,
  Moon,
  RotateCw,
  Sun,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { getInitialDarkMode } from "./theme";
import { isPdfFile, isPdfPath } from "./pdfFiles";

const THEME_STORAGE_KEY = "pdf-studio-theme";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export default function App() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [dark, setDark] = useState(() =>
    getInitialDarkMode(
      window.localStorage.getItem(THEME_STORAGE_KEY),
      window.matchMedia("(prefers-color-scheme: dark)").matches,
    ),
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [nativeDroppedPath, setNativeDroppedPath] = useState<string | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [error, setError] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1.35);
  const [rotation, setRotation] = useState(0);
  const [activeSection, setActiveSection] = useState("Home");
  const [toolSearch, setToolSearch] = useState("");

  const handleToolSearchKeyDown = (key: string) => {
    if (key === "Escape") {
      setToolSearch("");
      return;
    }
    if (key !== "Enter") return;

    const query = toolSearch.trim().toLowerCase();
    const sections = [
      { label: "home", section: "Home" },
      { label: "recent", section: "Recent" },
      { label: "organize", section: "Organize" },
      { label: "pages", section: "Organize" },
      { label: "edit", section: "Edit" },
      { label: "annotate", section: "Edit" },
      { label: "convert", section: "Convert" },
      { label: "security", section: "Security" },
      { label: "protect", section: "Security" },
      { label: "ocr", section: "OCR" },
      { label: "scan", section: "OCR" },
    ];
    const match = sections.find((item) => item.label.includes(query));
    if (match) {
      setActiveSection(match.section);
      setToolSearch("");
    }
  };

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    window.localStorage.setItem(THEME_STORAGE_KEY, dark ? "dark" : "light");
  }, [dark]);

  const openNativePdf = useCallback(async (path: string) => {
    setIsLoading(true);
    setError("");
    setSelectedFile(null);
    setNativeDroppedPath(path);
    setPdfBytes(null);
    setPageCount(0);
    setCurrentPage(1);
    setZoom(1.35);
    setRotation(0);

    try {
      const bytes = await readFile(path);
      setPdfBytes(bytes);
    } catch (cause) {
      setNativeDroppedPath(null);
      setError(
        cause instanceof Error ? cause.message : "Could not read the dropped PDF.",
      );
      setIsLoading(false);
    }
  }, []);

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
          setPdfBytes(null);
          setError("Please choose a valid PDF file.");
          return;
        }

        void openNativePdf(path);
      })
      .then((stopListening) => {
        if (cancelled) {
          stopListening();
        } else {
          unlisten = stopListening;
        }
      });

    return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <span className="brand-mark"><FilePlus2 size={19} /></span>
          <span><strong>PDF Studio</strong><small>Workspace</small></span>
        </div>
        <button className="sidebar-open" onClick={() => fileInputRef.current?.click()}><FolderOpen size={17} /> Open PDF</button>
        <nav className="side-nav" aria-label="Main navigation">
          <span className="nav-label">WORKSPACE</span>
          <button className={activeSection === "Home" ? "nav-item active" : "nav-item"} onClick={() => setActiveSection("Home")}><Home size={17} /> Home</button>
          <button className={activeSection === "Recent" ? "nav-item active" : "nav-item"} onClick={() => setActiveSection("Recent")}><Clock3 size={17} /> Recent files</button>
          <span className="nav-label">PDF TOOLS</span>
          <button className={activeSection === "Organize" ? "nav-item active" : "nav-item"} onClick={() => setActiveSection("Organize")}><Scissors size={17} /> Organize pages</button>
          <button className={activeSection === "Edit" ? "nav-item active" : "nav-item"} onClick={() => setActiveSection("Edit")}><PencilRuler size={17} /> Edit & annotate</button>
          <button className={activeSection === "Convert" ? "nav-item active" : "nav-item"} onClick={() => setActiveSection("Convert")}><FileOutput size={17} /> Convert PDF</button>
          <button className={activeSection === "Security" ? "nav-item active" : "nav-item"} onClick={() => setActiveSection("Security")}><ShieldCheck size={17} /> Security</button>
          <button className={activeSection === "OCR" ? "nav-item active" : "nav-item"} onClick={() => setActiveSection("OCR")}><ScanText size={17} /> OCR & scan</button>
        </nav>
        <div className="sidebar-bottom">
          <button className="nav-item" onClick={() => setDark((value) => !value)}>{dark ? <Sun size={17} /> : <Moon size={17} />}{dark ? "Light appearance" : "Dark appearance"}</button>
          <div className="offline-card"><span className="status-dot" /><span><strong>Works offline</strong><small>Your files stay on this device</small></span></div>
        </div>
      </aside>
      <section className="main-column">
        <header className="topbar">
          <div className="breadcrumb"><span>Workspace</span><span className="breadcrumb-divider">/</span><strong>{activeSection}</strong></div>
          <div className="topbar-actions">
            <label className="search-shell"><Search size={16} /><input aria-label="Search tools and sections" placeholder="Search tools" value={toolSearch} onChange={(event) => setToolSearch(event.currentTarget.value)} onKeyDown={(event) => { if (event.key === "Escape") setToolSearch(""); if (event.key === "Enter") { const query = toolSearch.trim().toLowerCase(); const match = [{ label: "home", section: "Home" }, { label: "recent", section: "Recent" }, { label: "organize", section: "Organize" }, { label: "pages", section: "Organize" }, { label: "edit", section: "Edit" }, { label: "annotate", section: "Edit" }, { label: "convert", section: "Convert" }, { label: "security", section: "Security" }, { label: "protect", section: "Security" }, { label: "ocr", section: "OCR" }, { label: "scan", section: "OCR" }].find((item) => item.label.includes(query)); if (match) { setActiveSection(match.section); setToolSearch(""); } }} /><kbd>⌘ K</kbd></label>
            <button className="icon-button settings-button" aria-label="Toggle appearance" onClick={() => setDark((value) => !value)}>{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
          </div>
        </header>
        <input ref={fileInputRef} className="file-input" type="file" accept=".pdf,application/pdf" aria-label="Choose a PDF file" onChange={(event) => { void acceptFile(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
        <div className="workspace-content">
          {activeSection === "Home" ? (
            <>
              {!pdfBytes ? (
                <div className="welcome-layout">
                  <div className="welcome-copy">
                    <span className="eyebrow">YOUR DOCUMENT WORKSPACE</span>
                    <h1>Everything you need<br />to work with PDFs.</h1>
                    <p>Open a document to read, organize, edit and manage your files—all in one private workspace.</p>
                    <button className="primary-button welcome-open" onClick={() => fileInputRef.current?.click()}><FolderOpen size={17} /> Open a PDF</button>
                    <span className="local-note"><ShieldCheck size={14} /> Local files. No uploads. No account required.</span>
                  </div>
                  <div className="welcome-art" aria-hidden="true"><div className="art-back-page"></div><div className="art-front-page"><div className="art-pdf-icon">PDF</div><i></i><i></i><i></i><i></i><div className="art-chart"><b></b><b></b><b></b><b></b><b></b></div></div><div className="art-float-chip"><FileCheck2 size={16} /> Ready when you are</div></div>
                  <div className="quick-tools">
                    <div className="section-heading"><div><span className="eyebrow">GET STARTED</span><h2>Popular tools</h2></div><span className="muted-label">More tools are being added</span></div>
                    <div className="quick-tool-grid">
                      <button className="quick-tool" onClick={() => setActiveSection("Organize")}><span className="tool-icon violet"><Scissors size={19} /></span><strong>Organize pages</strong><small>Reorder, rotate and extract</small></button>
                      <button className="quick-tool" onClick={() => setActiveSection("Edit")}><span className="tool-icon blue"><PencilRuler size={19} /></span><strong>Edit & annotate</strong><small>Markup and add notes</small></button>
                      <button className="quick-tool" onClick={() => setActiveSection("Convert")}><span className="tool-icon orange"><FileOutput size={19} /></span><strong>Convert files</strong><small>PDF and image formats</small></button>
                      <button className="quick-tool" onClick={() => setActiveSection("Security")}><span className="tool-icon green"><ShieldCheck size={19} /></span><strong>Protect PDF</strong><small>Privacy and document security</small></button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="pdf-viewer">
                  <div className="document-heading"><div className="document-title"><FileCheck2 size={18} /><div><strong>{selectedName}</strong><small>PDF document · {pageCount} pages</small></div></div><button className="icon-button" aria-label="Close PDF" onClick={clearPdf}><X size={18} /></button></div>
                  <div className="viewer-toolbar">
                    <div className="page-controls"><button className="icon-button compact-button" aria-label="Previous page" disabled={currentPage <= 1 || isLoading} onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}><ChevronLeft size={16} /></button><span className="page-indicator">{currentPage} <i>/</i> {pageCount}</span><button className="icon-button compact-button" aria-label="Next page" disabled={currentPage >= pageCount || isLoading} onClick={() => setCurrentPage((page) => Math.min(pageCount, page + 1))}><ChevronRight size={16} /></button></div>
                    <div className="zoom-controls"><button className="icon-button compact-button" aria-label="Zoom out" disabled={zoom <= 0.5 || isLoading} onClick={() => setZoom((value) => Math.max(0.5, Number((value - 0.25).toFixed(2))))}><ZoomOut size={16} /></button><span className="zoom-indicator">{Math.round((zoom / 1.35) * 100)}%</span><button className="icon-button compact-button" aria-label="Zoom in" disabled={zoom >= 3 || isLoading} onClick={() => setZoom((value) => Math.min(3, Number((value + 0.25).toFixed(2))))}><ZoomIn size={16} /></button><button className="icon-button compact-button" aria-label="Rotate page" disabled={isLoading} onClick={() => setRotation((value) => (value + 90) % 360)}><RotateCw size={16} /></button></div>
                  </div>
                  <div className="page-stage"><canvas ref={canvasRef} aria-label={`PDF page ${currentPage}`} /></div>
                </div>
              )}
              {error && <p className="file-error" role="alert">{error}</p>}
              {isLoading && <p className="loading-status" role="status">Opening PDF…</p>}
              {!pdfBytes && <div className="drop-hint" onDragOver={(event) => event.preventDefault()} onDrop={handleDrop}><Upload size={15} /> You can also drag and drop a PDF anywhere here</div>}
            </>
          ) : (
            <div className="coming-soon-panel"><span className="tool-icon blue"><Settings size={22} /></span><span className="eyebrow">PDF STUDIO WORKSPACE</span><h1>{activeSection}</h1><p>This workspace is being built. Its tools will be added with local processing, clear controls and undo-safe workflows.</p><button className="secondary-button" onClick={() => setActiveSection("Home")}><Home size={16} /> Back to Home</button></div>
          )}
        </div>
        <footer className="statusbar"><span><span className="status-dot" /> All files processed locally</span><span>PDF Studio · Offline-first</span></footer>
      </section>
    </main>
  );}
