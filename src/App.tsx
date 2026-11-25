import { useCallback, useEffect, useRef, useState } from "react";
import type { DragEvent } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { readFile } from "@tauri-apps/plugin-fs";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  FilePlus2,
  Search,
  Download,
  History,
  RefreshCw,
  ExternalLink,
  Moon,
  RotateCw,
  Sun,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  compareVersions,
  detectPlatform,
  fetchStableReleases,
  findPlatformAsset,
  readUpdateHistory,
  recordVersionChange,
} from "./updateManager";
import type { AppRelease } from "./updateManager";
import { getInitialDarkMode } from "./theme";
import { isPdfFile, isPdfPath } from "./pdfFiles";
import { findTextMatches } from "./pdfSearch";
import {
  fillPdfFormFields,
  flattenPdfForm,
  listPdfFormFields,
} from "./pdfForms";
import type { PdfFormFieldInfo } from "./pdfForms";
import { removePdfMetadata } from "./pdfSecurity";
import { imagesToPdf } from "./pdfConvert";
import {
  addPageNumbers,
  addTextAnnotation,
  addWatermark,
} from "./pdfAnnotations";
import {
  deletePdfPages,
  extractPdfPages,
  mergePdfs,
  reorderPdfPages,
  rotatePdfPage,
} from "./pdfOperations";

const THEME_STORAGE_KEY = "pdf-studio-theme";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export default function App() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mergeInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const thumbnailContainerRef = useRef<HTMLDivElement>(null);
  const thumbnailCanvasRefs = useRef<Map<number, HTMLCanvasElement>>(new Map());
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchSequence = useRef(0);

  const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
    const buffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(buffer).set(bytes);
    return buffer;
  };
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
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [error, setError] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1.35);
  const [rotation, setRotation] = useState(0);
  const [activeSection, setActiveSection] = useState("Home");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<
    { page: number; snippet: string }[]
  >([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [pageListInput, setPageListInput] = useState("");
  const [watermarkText, setWatermarkText] = useState("CONFIDENTIAL");
  const [annotationText, setAnnotationText] = useState("");
  const [formFields, setFormFields] = useState<PdfFormFieldInfo[]>([]);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [outlineEntries, setOutlineEntries] = useState<
    { title: string; page: number | null; depth: number }[]
  >([]);
  const [showOutline, setShowOutline] = useState(false);
  const [showPageText, setShowPageText] = useState(false);
  const [pageText, setPageText] = useState("");
  const [isExtractingText, setIsExtractingText] = useState(false);
  const [installedVersion, setInstalledVersion] = useState("0.1.0");
  const [releases, setReleases] = useState<AppRelease[]>([]);
  const [updateHistory, setUpdateHistory] = useState(() =>
    readUpdateHistory(window.localStorage),
  );
  const [isCheckingUpdates, setIsCheckingUpdates] = useState(false);
  const [updateError, setUpdateError] = useState("");
  const [updateStatus, setUpdateStatus] = useState("");
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [pendingRelease, setPendingRelease] = useState<AppRelease | null>(null);

  useEffect(() => {
    let active = true;
    void getVersion()
      .catch(() => "0.1.0")
      .then((version) => {
        if (!active) return;
        setInstalledVersion(version);
        recordVersionChange(window.localStorage, version);
        setUpdateHistory(readUpdateHistory(window.localStorage));
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setPageText("");
    setShowPageText(false);
  }, [pdfBytes, currentPage]);

  useEffect(() => {
    if (!pdfBytes) {
      setFormFields([]);
      setFormValues({});
      return;
    }

    let cancelled = false;
    void listPdfFormFields(pdfBytes)
      .then((fields) => {
        if (cancelled) return;
        setFormFields(fields);
        setFormValues(
          Object.fromEntries(fields.map((field) => [field.name, field.value])),
        );
      })
      .catch(() => {
        if (!cancelled) {
          setFormFields([]);
          setFormValues({});
        }
      });

    return () => {
      cancelled = true;
    };
  }, [pdfBytes]);

  useEffect(() => {
    if (!pdfBytes) {
      setOutlineEntries([]);
      return;
    }

    let cancelled = false;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | undefined;
    const loadOutline = async () => {
      try {
        loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice() });
        const pdf = await loadingTask.promise;
        const outline = await pdf.getOutline();
        const entries: {
          title: string;
          page: number | null;
          depth: number;
        }[] = [];

        const visit = async (
          items: NonNullable<typeof outline>,
          depth: number,
        ): Promise<void> => {
          for (const item of items) {
            if (cancelled) return;
            let page: number | null = null;
            if (item.dest) {
              const destination =
                typeof item.dest === "string"
                  ? await pdf.getDestination(item.dest)
                  : item.dest;
              if (destination?.[0] && typeof destination[0] === "object") {
                page = (await pdf.getPageIndex(destination[0])) + 1;
              }
            }
            entries.push({ title: item.title, page, depth });
            if (item.items.length > 0) {
              await visit(item.items, depth + 1);
            }
          }
        };

        if (outline) await visit(outline, 0);
        if (!cancelled) setOutlineEntries(entries);
      } catch {
        if (!cancelled) setOutlineEntries([]);
      } finally {
        try {
          await loadingTask?.destroy();
        } catch {
          // The document may already be closed during replacement.
        }
      }
    };

    void loadOutline();
    return () => {
      cancelled = true;
      void loadingTask?.destroy();
    };
  }, [pdfBytes]);

  useEffect(() => {
    if (!pdfBytes || pageCount === 0) return;

    let cancelled = false;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | undefined;
    const renderTasks: pdfjsLib.RenderTask[] = [];
    const rendered = new Set<number>();
    const canvases = thumbnailCanvasRefs.current;
    const container = thumbnailContainerRef.current;
    if (!container) return;

    let thumbnailObserverCleanup = () => {};
    const renderThumbnails = async () => {
      try {
        loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice() });
        const pdf = await loadingTask.promise;
        if (cancelled) return;

        const observer = new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (!entry.isIntersecting) continue;
              const canvas = entry.target as HTMLCanvasElement;
              const pageNumber = Number(canvas.dataset.page);
              if (!pageNumber || rendered.has(pageNumber)) continue;
              rendered.add(pageNumber);
              observer.unobserve(canvas);

              void pdf.getPage(pageNumber).then(async (page) => {
                if (cancelled) return;
                const viewport = page.getViewport({ scale: 0.22 });
                const context = canvas.getContext("2d");
                if (!context) return;
                canvas.width = Math.ceil(viewport.width);
                canvas.height = Math.ceil(viewport.height);
                const task = page.render({ canvasContext: context, viewport });
                renderTasks.push(task);
                await task.promise;
              }).catch(() => {
                rendered.delete(pageNumber);
              });
            }
          },
          { root: container, rootMargin: "120px" },
        );

        canvases.forEach((canvas) => observer.observe(canvas));
        thumbnailObserverCleanup = () => observer.disconnect();
      } catch {
        // The main viewer remains available if thumbnail rendering fails.
      }
    };

    void renderThumbnails();

    return () => {
      cancelled = true;
      thumbnailObserverCleanup();
      renderTasks.forEach((task) => task.cancel());
      void loadingTask?.destroy();
    };
  }, [pdfBytes, pageCount]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    window.localStorage.setItem(THEME_STORAGE_KEY, dark ? "dark" : "light");
  }, [dark]);

  const openNativePdf = useCallback(async (path: string) => {
    setIsLoading(true);
    searchSequence.current += 1;
    setSearchResults([]);
    setSearchError("");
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
        cause instanceof Error
          ? cause.message
          : "Could not read the dropped PDF.",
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
          setIsLoading(false);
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

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [openNativePdf]);

  const acceptFile = async (file: File | undefined) => {
    if (!file) return;

    if (!isPdfFile(file.name, file.type)) {
      setIsLoading(false);
      setSelectedFile(null);
      setNativeDroppedPath(null);
      setPdfBytes(null);
      setError("Please choose a valid PDF file.");
      return;
    }

    searchSequence.current += 1;
    setSearchResults([]);
    setSearchError("");
    setIsLoading(true);
    setSelectedFile(file);
    setNativeDroppedPath(null);
    setPdfBytes(null);
    setPageCount(0);
    setCurrentPage(1);
    setZoom(1.35);
    setRotation(0);
    setError("");

    try {
      setPdfBytes(new Uint8Array(await file.arrayBuffer()));
    } catch {
      setSelectedFile(null);
      setError("Could not read the selected PDF.");
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!pdfBytes) return;

    let cancelled = false;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | undefined;
    let renderTask: pdfjsLib.RenderTask | undefined;

    const renderCurrentPage = async () => {
      try {
        loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice() });
        const pdf = await loadingTask.promise;
        if (cancelled) return;

        setPageCount(pdf.numPages);
        const pageNumber = Math.min(currentPage, pdf.numPages);
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;

        const viewport = page.getViewport({ scale: zoom, rotation });
        const canvas = canvasRef.current;
        const context = canvas?.getContext("2d");
        if (!canvas || !context) {
          throw new Error("Could not initialize the PDF canvas.");
        }

        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        renderTask = page.render({ canvasContext: context, viewport });
        await renderTask.promise;

        if (!cancelled) {
          setIsLoading(false);
        }
      } catch (cause) {
        if (!cancelled) {
          setError(
            cause instanceof Error
              ? cause.message
              : "This PDF could not be opened.",
          );
          setIsLoading(false);
        }
      }
    };

    void renderCurrentPage();

    return () => {
      cancelled = true;
      renderTask?.cancel();
      void loadingTask?.destroy();
    };
  }, [pdfBytes, currentPage, zoom, rotation]);

  const checkForUpdates = async () => {
    setIsCheckingUpdates(true);
    setUpdateError("");
    setUpdateStatus("");
    try {
      const availableReleases = await fetchStableReleases();
      setReleases(availableReleases);
      setLastCheckedAt(new Date().toISOString());
      const latest = availableReleases[0];
      if (latest && compareVersions(latest.tag_name, installedVersion) > 0) {
        setPendingRelease(latest);
        setUpdateStatus("A newer version is available.");
      } else {
        setUpdateStatus(
          latest
            ? "You are using the latest published version."
            : "No stable releases have been published yet.",
        );
      }
    } catch (cause) {
      setUpdateError(
        cause instanceof Error
          ? cause.message
          : "Could not check GitHub for updates.",
      );
    } finally {
      setIsCheckingUpdates(false);
    }
  };

  const openReleaseInstaller = (release: AppRelease) => {
    const platform = detectPlatform(navigator.userAgent);
    const asset = findPlatformAsset(release, platform);
    const destination = asset?.browser_download_url ?? release.html_url;
    window.open(destination, "_blank", "noopener,noreferrer");
  };

  const extractCurrentPageText = async () => {
    if (!pdfBytes) return;
    setIsExtractingText(true);
    setError("");
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | undefined;
    try {
      loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice() });
      const pdf = await loadingTask.promise;
      const page = await pdf.getPage(currentPage);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ")
        .trim();
      setPageText(text);
      setShowPageText(true);
      if (!text) setError("No selectable text was found on this page.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not extract page text.",
      );
    } finally {
      try {
        await loadingTask?.destroy();
      } catch {
        // The document may already be closed after an extraction error.
      }
      setIsExtractingText(false);
    }
  };

  const copyCurrentPageText = async () => {
    if (!pageText) return;
    try {
      await navigator.clipboard.writeText(pageText);
    } catch {
      setError(
        "Clipboard access is unavailable. Select the text below and copy it.",
      );
      setShowPageText(true);
    }
  };

  const searchDocument = async () => {
    if (!pdfBytes || !searchQuery.trim()) return;

    const sequence = ++searchSequence.current;
    setIsSearching(true);
    setSearchError("");
    setSearchResults([]);

    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | undefined;
    try {
      loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice() });
      const pdf = await loadingTask.promise;
      const query = searchQuery.trim().toLocaleLowerCase();
      const results: { page: number; snippet: string }[] = [];

      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        if (sequence !== searchSequence.current) return;
        const page = await pdf.getPage(pageNumber);
        const content = await page.getTextContent();
        const text = content.items
          .map((item) => ("str" in item ? item.str : ""))
          .join(" ");
        results.push(
          ...findTextMatches(text, query, pageNumber, 5000 - results.length),
        );
        if (results.length >= 5000) break;
      }

      if (sequence === searchSequence.current) {
        setSearchResults(results);
        if (results.length === 0) {
          setSearchError("No matches found in this document.");
        }
      }
    } catch (cause) {
      if (sequence === searchSequence.current) {
        setSearchError(
          cause instanceof Error ? cause.message : "Could not search this PDF.",
        );
      }
    } finally {
      try {
        await loadingTask?.destroy();
      } catch {
        // A cancelled search may already have destroyed its loading task.
      }
      if (sequence === searchSequence.current) setIsSearching(false);
    }
  };

  const applyPdfEdit = async (
    operation: () => Promise<Uint8Array>,
  ) => {
    if (!pdfBytes) return;
    searchSequence.current += 1;
    setIsLoading(true);
    setError("");
    try {
      const updatedBytes = await operation();
      const outputName = selectedName ?? "document.pdf";
      const file = new File([toArrayBuffer(updatedBytes)], outputName, {
        type: "application/pdf",
      });
      setSelectedFile(file);
      setNativeDroppedPath(null);
      setPdfBytes(updatedBytes);
      setCurrentPage(1);
      setPageListInput("");
      setSearchResults([]);
      setSearchQuery("");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not update this PDF.",
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleMergeFiles = async (files: FileList | null) => {
    if (!files || files.length < 2) {
      setError("Choose at least two PDF files to merge.");
      return;
    }
    searchSequence.current += 1;
    setIsLoading(true);
    setError("");
    try {
      const documents = await Promise.all(
        Array.from(files).map(async (file) => {
          if (!isPdfFile(file.name, file.type)) {
            throw new Error(`${file.name} is not a valid PDF file.`);
          }
          return new Uint8Array(await file.arrayBuffer());
        }),
      );
      const mergedBytes = await mergePdfs(documents);
      const mergedFile = new File(
        [toArrayBuffer(mergedBytes)],
        "merged-document.pdf",
        {
          type: "application/pdf",
        },
      );
      setSelectedFile(mergedFile);
      setNativeDroppedPath(null);
      setPdfBytes(mergedBytes);
      setCurrentPage(1);
      setError("");
      setActiveSection("Home");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not merge these PDFs.",
      );
    } finally {
      setIsLoading(false);
      if (mergeInputRef.current) mergeInputRef.current.value = "";
    }
  };

  const handleImageFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    searchSequence.current += 1;
    setIsLoading(true);
    setError("");
    try {
      const images = await Promise.all(
        Array.from(files).map(async (file) => ({
          name: file.name,
          mimeType: file.type,
          bytes: new Uint8Array(await file.arrayBuffer()),
        })),
      );
      const converted = await imagesToPdf(images);
      const outputFile = new File(
        [toArrayBuffer(converted)],
        "images-converted.pdf",
        { type: "application/pdf" },
      );
      setSelectedFile(outputFile);
      setNativeDroppedPath(null);
      setPdfBytes(converted);
      setCurrentPage(1);
      setActiveSection("Home");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not convert these images.",
      );
    } finally {
      setIsLoading(false);
      if (imageInputRef.current) imageInputRef.current.value = "";
    }
  };

  const exportPdfText = async () => {
    if (!pdfBytes) return;
    setIsLoading(true);
    setError("");
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | undefined;
    try {
      loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice() });
      const pdf = await loadingTask.promise;
      const pages: string[] = [];
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        const page = await pdf.getPage(pageNumber);
        const content = await page.getTextContent();
        pages.push(
          content.items
            .map((item) => ("str" in item ? item.str : ""))
            .join(" ")
            .trim(),
        );
      }
      const text = pages
        .map((page, index) => `--- Page ${index + 1} ---\n${page}`)
        .join("\n\n");
      const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${(selectedName ?? "document").replace(
        /\.pdf$/i,
        "",
      )}.txt`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not export PDF text.",
      );
    } finally {
      try {
        await loadingTask?.destroy();
      } catch {
        // The PDF task may already be closed after an export error.
      }
      setIsLoading(false);
    }
  };

  const exportCurrentPageAsPng = () => {
    const canvas = canvasRef.current;
    if (!canvas || !selectedName) return;
    canvas.toBlob((blob) => {
      if (!blob) {
        setError("Could not export this page as an image.");
        return;
      }
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${selectedName.replace(
        /\.pdf$/i,
        "",
      )}-page-${currentPage}.png`;
      anchor.click();
      URL.revokeObjectURL(url);
    }, "image/png");
  };

  const getPageNumbers = () =>
    pageListInput
      .split(",")
      .map((value) => Number(value.trim()))
      .filter((value) => Number.isInteger(value) && value > 0);

  const downloadOriginal = () => {
    if (!pdfBytes || !selectedName) return;
    const blob = new Blob([toArrayBuffer(pdfBytes)], {
      type: "application/pdf",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = selectedName.toLowerCase().endsWith(".pdf")
      ? selectedName
      : `${selectedName}.pdf`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    const handleKeyboard = (event: KeyboardEvent) => {
      const target = event.target;
      const isTyping =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement && target.isContentEditable);

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        if (pdfBytes) {
          event.preventDefault();
          searchInputRef.current?.focus();
        }
        return;
      }
      if (event.key === "Escape") {
        setSearchQuery("");
        setSearchResults([]);
        setSearchError("");
        searchInputRef.current?.blur();
        return;
      }
      if (isTyping || !pdfBytes || isLoading) return;
      if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault();
        setCurrentPage((page) => Math.min(pageCount, page + 1));
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        setCurrentPage((page) => Math.max(1, page - 1));
      }
    };

    window.addEventListener("keydown", handleKeyboard);
    return () => window.removeEventListener("keydown", handleKeyboard);
  }, [pdfBytes, pageCount, isLoading]);

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    void acceptFile(event.dataTransfer.files[0]);
  };

  const selectedName =
    nativeDroppedPath?.split(/[\\/]/).pop() ?? selectedFile?.name;

  const clearPdf = () => {
    searchSequence.current += 1;
    setSearchResults([]);
    setSearchQuery("");
    setSearchError("");
    setSelectedFile(null);
    setNativeDroppedPath(null);
    setPdfBytes(null);
    setPageCount(0);
    setCurrentPage(1);
    setZoom(1.35);
    setRotation(0);
    setError("");
    setSearchQuery("");
    setSearchResults([]);
    setSearchError("");
    setIsLoading(false);
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <span className="brand-mark"><FilePlus2 size={19} /></span>
          <span><strong>PDF Studio</strong><small>Workspace</small></span>
        </div>
        <button
          className="sidebar-open"
          onClick={() => fileInputRef.current?.click()}
        >
          <Upload size={16} />
          Open PDF
        </button>
        <nav className="side-nav" aria-label="Main navigation">
          <span className="nav-label">WORKSPACE</span>
          <button
            className={
              activeSection === "Home" ? "nav-item active" : "nav-item"
            }
            onClick={() => setActiveSection("Home")}
          >
            <FilePlus2 size={17} />
            Home
          </button>
          <button
            className={
              activeSection === "Recent" ? "nav-item active" : "nav-item"
            }
            onClick={() => setActiveSection("Recent")}
          >
            <FileCheck2 size={17} />
            Recent files
          </button>
          <span className="nav-label">PDF TOOLS</span>
          <button
            className={
              activeSection === "Organize pages"
                ? "nav-item active"
                : "nav-item"
            }
            onClick={() => setActiveSection("Organize pages")}
          >
            <Upload size={17} />
            Organize pages
          </button>
          <button
            className={
              activeSection === "Edit & annotate"
                ? "nav-item active"
                : "nav-item"
            }
            onClick={() => setActiveSection("Edit & annotate")}
          >
            <FileCheck2 size={17} />
            Edit & annotate
          </button>
          <button
            className={
              activeSection === "Convert PDF" ? "nav-item active" : "nav-item"
            }
            onClick={() => setActiveSection("Convert PDF")}
          >
            <FilePlus2 size={17} />
            Convert PDF
          </button>
          <button
            className={
              activeSection === "Forms & Signing"
                ? "nav-item active"
                : "nav-item"
            }
            onClick={() => setActiveSection("Forms & Signing")}
          >
            <FileCheck2 size={17} />
            Forms & Signing
          </button>
          <button
            className={
              activeSection === "Security" ? "nav-item active" : "nav-item"
            }
            onClick={() => setActiveSection("Security")}
          >
            <FileCheck2 size={17} />
            Security
          </button>
          <button
            className={
              activeSection === "OCR & scan" ? "nav-item active" : "nav-item"
            }
            onClick={() => setActiveSection("OCR & scan")}
          >
            <FilePlus2 size={17} />
            OCR & scan
          </button>
          <span className="nav-label">APPLICATION</span>
          <button
            className={
              activeSection === "Updates" ? "nav-item active" : "nav-item"
            }
            onClick={() => setActiveSection("Updates")}
          >
            <RefreshCw size={17} />
            Updates
          </button>
        </nav>
        <div className="sidebar-bottom">
          <div className="offline-card">
            <span className="status-dot" />
            <span>
              <strong>Works offline</strong>
              <small>Your files stay on this device</small>
            </span>
          </div>
        </div>
      </aside>
      <div className="main-column">
        <main className="app">
      <header>
        <strong className="brand">Workspace · {activeSection}</strong>
        <button
          className="icon-button"
          aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
          aria-pressed={dark}
          onClick={() => setDark((value) => !value)}
        >
          {dark ? <Sun /> : <Moon />}
        </button>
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

      {activeSection === "Updates" ? (
        <section className="tool-workspace updates-workspace">
          <div className="tool-workspace-heading">
            <span className="eyebrow">VERSION & RELEASES</span>
            <h1>Updates</h1>
            <p>
              PDF Studio works offline. This page contacts GitHub only when you
              press Check updates. Your PDFs are never sent.
            </p>
          </div>
          <div className="tool-workspace-card update-current-card">
            <div>
              <span className="update-muted">Installed version</span>
              <h2>PDF Studio {installedVersion}</h2>
              <p>
                {lastCheckedAt
                  ? "Last checked " + new Date(lastCheckedAt).toLocaleString()
                  : "Updates are never checked automatically."}
              </p>
              {updateStatus && (
                <p className="update-status" role="status">{updateStatus}</p>
              )}
              {updateError && (
                <p className="file-error" role="alert">{updateError}</p>
              )}
            </div>
            <button
              className="primary-button update-check-button"
              disabled={isCheckingUpdates}
              onClick={() => void checkForUpdates()}
            >
              <RefreshCw size={16} />
              {isCheckingUpdates ? "Checking…" : "Check updates"}
            </button>
          </div>
          <div className="tool-workspace-card">
            <h2>Release archive</h2>
            <p>
              Every published version stays available. Choose an older
              installer to return to that version.
            </p>
            {releases.length === 0 ? (
              <p className="update-muted">
                Press Check updates to load the release archive.
              </p>
            ) : (
              <div className="release-list">
                {releases.map((release) => {
                  const isInstalled =
                    compareVersions(release.tag_name, installedVersion) === 0;
                  const isNewer =
                    compareVersions(release.tag_name, installedVersion) > 0;
                  return (
                    <article className="release-row" key={release.tag_name}>
                      <div className="release-details">
                        <strong>{release.name || release.tag_name}</strong>
                        <span>
                          {release.published_at
                            ? new Date(
                                release.published_at,
                              ).toLocaleDateString()
                            : "Release date unavailable"}
                          {" · "}
                          {release.tag_name}
                        </span>
                        {release.body && (
                          <details>
                            <summary>Release notes</summary>
                            <p>{release.body}</p>
                          </details>
                        )}
                      </div>
                      <div className="release-actions">
                        {isInstalled ? (
                          <span className="release-current">Installed</span>
                        ) : (
                          <button
                            className="secondary-button"
                            onClick={() => openReleaseInstaller(release)}
                          >
                            {isNewer ? "Download update" : "Rollback installer"}
                            <ExternalLink size={13} />
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
          <div className="tool-workspace-card">
            <h2><History size={17} /> Update history</h2>
            <p>
              Version changes are detected locally the next time the app
              starts after installing another release.
            </p>
            {updateHistory.length === 0 ? (
              <p className="update-muted">No version changes recorded yet.</p>
            ) : (
              <div className="release-list">
                {updateHistory.map((record, index) => (
                  <div className="history-row" key={record.date + index}>
                    <span>
                      {record.kind === "rolled-back"
                        ? "Rolled back"
                        : "Updated"}
                    </span>
                    <strong>{record.fromVersion} → {record.toVersion}</strong>
                    <small>{new Date(record.date).toLocaleString()}</small>
                  </div>
                ))}
              </div>
            )}
          </div>
          <p className="tool-help">
            Rollback currently downloads the selected older installer; run it
            to reinstall that version. Signed one-click installation and
            automatic rollback are planned after secure updater signing keys
            are configured.
          </p>
        </section>
      ) : activeSection === "Convert PDF" ? (
        <section className="tool-workspace">
          <div className="tool-workspace-heading">
            <span className="eyebrow">FILE CONVERSION</span>
            <h1>Convert documents and images</h1>
            <p>
              Convert common image formats into a PDF, or export readable PDF
              content locally.
            </p>
          </div>
          <div className="tool-workspace-card">
            <h2>Images to PDF</h2>
            <p>Combine PNG and JPEG images into a multi-page PDF.</p>
            <input
              ref={imageInputRef}
              className="file-input"
              type="file"
              accept="image/png,image/jpeg,.png,.jpg,.jpeg"
              multiple
              aria-label="Choose images to convert to PDF"
              onChange={(event) =>
                void handleImageFiles(event.currentTarget.files)
              }
            />
            <button
              className="primary-button"
              disabled={isLoading}
              onClick={() => imageInputRef.current?.click()}
            >
              Choose images
            </button>
          </div>
          {pdfBytes ? (
            <div className="tool-workspace-card">
              <h2>Export current PDF</h2>
              <p>{selectedName} · {pageCount} pages</p>
              <div className="tool-action-grid">
                <button
                  className="secondary-button"
                  disabled={isLoading}
                  onClick={() => void exportPdfText()}
                >
                  Export all text (.txt)
                </button>
                <button
                  className="secondary-button"
                  disabled={isLoading}
                  onClick={exportCurrentPageAsPng}
                >
                  Export current page (.png)
                </button>
              </div>
            </div>
          ) : (
            <div className="tool-workspace-card">
              <h2>Open a PDF to convert it</h2>
              <p>
                Text and page image export are available after opening a PDF.
              </p>
              <button
                className="secondary-button"
                onClick={() => fileInputRef.current?.click()}
              >
                Open PDF
              </button>
            </div>
          )}
          {error && <p className="file-error" role="alert">{error}</p>}
        </section>
      ) : activeSection === "Security" ? (
        <section className="tool-workspace">
          <div className="tool-workspace-heading">
            <span className="eyebrow">DOCUMENT PRIVACY</span>
            <h1>Protect document privacy</h1>
            <p>Remove hidden document information before sharing a PDF.</p>
          </div>
          {pdfBytes ? (
            <>
              <div className="tool-workspace-card">
                <h2>Remove PDF metadata</h2>
                <p>
                  Removes the document information dictionary and embedded XMP
                  metadata,
                  including author, title and subject fields.
                </p>
                <button
                  className="primary-button"
                  disabled={isLoading}
                  onClick={() =>
                    void applyPdfEdit(() => removePdfMetadata(pdfBytes))
                  }
                >
                  Remove metadata
                </button>
              </div>
              <div className="tool-workspace-card">
                <h2>Flatten interactive form fields</h2>
                <p>
                  Turns form field appearances into page content so the fields
                  can
                  no
                  longer be edited as interactive controls.
                </p>
                <button
                  className="secondary-button"
                  disabled={isLoading}
                  onClick={() =>
                    void applyPdfEdit(() => flattenPdfForm(pdfBytes))
                  }
                >
                  Flatten form fields
                </button>
              </div>
              <p className="tool-help">
                Metadata removal is not content redaction. It does not hide
                visible text,
                images or sensitive information printed on the pages.
              </p>
            </>
          ) : (
            <div className="tool-workspace-card">
              <h2>Open a PDF first</h2>
              <p>Choose a PDF to inspect and remove its document metadata.</p>
              <button
                className="primary-button"
                onClick={() => fileInputRef.current?.click()}
              >
                Open PDF
              </button>
            </div>
          )}
          {error && <p className="file-error" role="alert">{error}</p>}
        </section>
      ) : activeSection === "Forms & Signing" ? (
        <section className="tool-workspace">
          <div className="tool-workspace-heading">
            <span className="eyebrow">FORMS & SIGNING</span>
            <h1>Fill interactive PDF forms</h1>
            <p>
              Enter form values locally, then flatten fields when you are ready
              to share a completed copy.
            </p>
          </div>
          {pdfBytes ? (
            <div className="tool-workspace-card">
              <h2>Form fields</h2>
              <p>{selectedName} · {formFields.length} fields detected</p>
              {formFields.length === 0 ? (
                <p>This PDF does not contain interactive form fields.</p>
              ) : (
                <div className="pdf-form-fields">
                  {formFields.map((field) => (
                    <label className="pdf-form-field" key={field.name}>
                      <span>{field.name}</span>
                      {field.type === "text" ? (
                        <input
                          className="page-list-input"
                          value={formValues[field.name] ?? ""}
                          onChange={(event) =>
                            setFormValues((values) => ({
                              ...values,
                              [field.name]: event.currentTarget.value,
                            }))
                          }
                        />
                      ) : field.type === "checkbox" ? (
                        <input
                          type="checkbox"
                          checked={formValues[field.name] === "true"}
                          onChange={(event) =>
                            setFormValues((values) => ({
                              ...values,
                              [field.name]: String(event.currentTarget.checked),
                            }))
                          }
                        />
                      ) : field.type === "choice" ? (
                        <select
                          className="page-list-input"
                          value={formValues[field.name] ?? ""}
                          onChange={(event) =>
                            setFormValues((values) => ({
                              ...values,
                              [field.name]: event.currentTarget.value,
                            }))
                          }
                        >
                          <option value="">Choose an option</option>
                          {field.options.map((option) => (
                            <option key={option} value={option}>
                              {option}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <small>Unsupported field type</small>
                      )}
                    </label>
                  ))}
                </div>
              )}
              <div className="tool-action-grid">
                <button
                  className="primary-button"
                  disabled={
                    isLoading ||
                    !formFields.some((field) => field.type !== "unsupported")
                  }
                  onClick={() =>
                    void applyPdfEdit(() =>
                      fillPdfFormFields(
                        pdfBytes,
                        Object.fromEntries(
                          formFields
                            .filter((field) => field.type !== "unsupported")
                            .map((field) => [
                              field.name,
                              formValues[field.name] ?? "",
                            ]),
                        ),
                      ),
                    )
                  }
                >
                  Save form values
                </button>
                <button
                  className="secondary-button"
                  disabled={isLoading || formFields.length === 0}
                  onClick={() =>
                    void applyPdfEdit(() => flattenPdfForm(pdfBytes))
                  }
                >
                  Flatten form fields
                </button>
              </div>
            </div>
          ) : (
            <div className="tool-workspace-card">
              <h2>Open a PDF first</h2>
              <p>Choose a fillable PDF form to see and edit its fields.</p>
              <button
                className="primary-button"
                onClick={() => fileInputRef.current?.click()}
              >
                Open PDF
              </button>
            </div>
          )}
          {error && <p className="file-error" role="alert">{error}</p>}
        </section>
      ) : activeSection === "Edit & annotate" ? (
        <section className="tool-workspace">
          <div className="tool-workspace-heading">
            <span className="eyebrow">EDIT & ANNOTATE</span>
            <h1>Make your PDF your own</h1>
            <p>
              Add a watermark, page numbers or a text note. Changes stay on your
              device.
            </p>
          </div>
          {pdfBytes ? (
            <>
              <div className="tool-workspace-card">
                <h2>Add a watermark</h2>
                <p>Stamp a subtle diagonal watermark across every page.</p>
                <input
                  className="page-list-input"
                  value={watermarkText}
                  onChange={(event) =>
                    setWatermarkText(event.currentTarget.value)
                  }
                  aria-label="Watermark text"
                  placeholder="Watermark text"
                />
                <button
                  className="primary-button"
                  disabled={isLoading || !watermarkText.trim()}
                  onClick={() =>
                    void applyPdfEdit(() =>
                      addWatermark(pdfBytes, watermarkText)
                    )
                  }
                >
                  Apply watermark
                </button>
              </div>
              <div className="tool-workspace-card">
                <h2>Add page numbers</h2>
                <p>Adds “Page x of y” at the bottom of every page.</p>
                <button
                  className="secondary-button"
                  disabled={isLoading}
                  onClick={() =>
                    void applyPdfEdit(() => addPageNumbers(pdfBytes))
                  }
                >
                  Add page numbers
                </button>
              </div>
              <div className="tool-workspace-card">
                <h2>Add a text note</h2>
                <p>
                  Place a text note near the bottom of the current page (
                  {currentPage}).
                </p>
                <input
                  className="page-list-input"
                  value={annotationText}
                  onChange={(event) =>
                    setAnnotationText(event.currentTarget.value)
                  }
                  aria-label="Annotation text"
                  placeholder="Write a note…"
                />
                <button
                  className="primary-button"
                  disabled={isLoading || !annotationText.trim()}
                  onClick={() =>
                    void applyPdfEdit(() =>
                      addTextAnnotation(pdfBytes, currentPage, annotationText),
                    )
                  }
                >
                  Add note to page
                </button>
              </div>
              <p className="tool-help">
                These actions add content to the PDF itself. Keep an untouched
                original if you need to preserve a clean copy.
              </p>
              <button
                className="secondary-button"
                onClick={() => setActiveSection("Home")}
              >
                Return to document
              </button>
            </>
          ) : (
            <div className="tool-workspace-card">
              <h2>Open a PDF first</h2>
              <p>
                Choose a document before adding watermarks, page numbers or
                notes.
              </p>
              <button
                className="primary-button"
                onClick={() => fileInputRef.current?.click()}
              >
                Open PDF
              </button>
            </div>
          )}
          {error && <p className="file-error" role="alert">{error}</p>}
        </section>
      ) : activeSection === "Organize pages" ? (
        <section className="tool-workspace">
          <div className="tool-workspace-heading">
            <span className="eyebrow">PAGE MANAGEMENT</span>
            <h1>Organize your PDF</h1>
            <p>
              Merge files, extract or remove pages, change page order and rotate
              pages.
            </p>
          </div>
          <div className="tool-workspace-card">
            <h2>Merge PDF files</h2>
            <p>Combine two or more PDF documents into one file.</p>
            <input
              ref={mergeInputRef}
              className="file-input"
              type="file"
              accept=".pdf,application/pdf"
              multiple
              aria-label="Choose PDF files to merge"
              onChange={(event) =>
                void handleMergeFiles(event.currentTarget.files)
              }
            />
            <button
              className="primary-button"
              onClick={() => mergeInputRef.current?.click()}
              disabled={isLoading}
            >
              <FilePlus2 size={16} /> Choose PDFs to merge
            </button>
          </div>
          {pdfBytes ? (
            <div className="tool-workspace-card">
              <h2>Manage current document</h2>
              <p>{selectedName} · {pageCount} pages</p>
              <label className="page-list-label" htmlFor="page-list-input">
                Page numbers (comma-separated)
              </label>
              <input
                id="page-list-input"
                className="page-list-input"
                value={pageListInput}
                onChange={(event) =>
                  setPageListInput(event.currentTarget.value)
                }
                placeholder="Example: 1, 3, 5"
              />
              <div className="tool-action-grid">
                <button
                  className="secondary-button"
                  disabled={isLoading || !getPageNumbers().length}
                  onClick={() =>
                    void applyPdfEdit(() =>
                      extractPdfPages(pdfBytes, getPageNumbers()),
                    )
                  }
                >
                  Extract pages
                </button>
                <button
                  className="secondary-button danger-button"
                  disabled={isLoading || !getPageNumbers().length}
                  onClick={() =>
                    void applyPdfEdit(() =>
                      deletePdfPages(pdfBytes, getPageNumbers()),
                    )
                  }
                >
                  Delete pages
                </button>
                <button
                  className="secondary-button"
                  disabled={isLoading || !getPageNumbers().length}
                  onClick={() =>
                    void applyPdfEdit(() =>
                      reorderPdfPages(pdfBytes, getPageNumbers()),
                    )
                  }
                >
                  Reorder all pages
                </button>
                <button
                  className="secondary-button"
                  disabled={isLoading}
                  onClick={() =>
                    void applyPdfEdit(() =>
                      rotatePdfPage(pdfBytes, currentPage, 90),
                    )
                  }
                >
                  <RotateCw size={15} /> Rotate current page
                </button>
              </div>
              <p className="tool-help">
                Reorder requires every page number exactly once. Page edits
                update the open document in memory; use Download PDF to save a
                copy.
              </p>
              <button
                className="primary-button"
                onClick={() => setActiveSection("Home")}
              >
                Return to document
              </button>
            </div>
          ) : (
            <div className="tool-workspace-card">
              <h2>Open a PDF first</h2>
              <p>
                Choose a document to extract, delete, reorder or rotate pages.
              </p>
              <button
                className="primary-button"
                onClick={() => fileInputRef.current?.click()}
              >
                Open PDF
              </button>
            </div>
          )}
          {error && <p className="file-error" role="alert">{error}</p>}
        </section>
      ) : activeSection === "Home" ? (
      <section className={pdfBytes ? "viewer-home" : "home"}>
        {!pdfBytes && (
          <>
            <div className="symbol">
              <FilePlus2 size={30} />
            </div>
            <h1>Your PDFs, all in one place</h1>
            <p>Open a PDF to get started. Your files stay on your device.</p>
          </>
        )}

        {!pdfBytes && (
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

        {selectedName && !pdfBytes && (
          <div className="selected-file" aria-live="polite">
            <FileCheck2 size={21} />
            <div className="selected-file-details">
              <strong>{selectedName}</strong>
              <span>
                {selectedFile
                  ? `${(
                      selectedFile.size / 1024 / 1024
                    ).toFixed(2)} MB · PDF selected`
                  : "PDF selected"}
              </span>
            </div>
            <button
              className="icon-button remove-file"
              aria-label="Clear selected PDF"
              onClick={clearPdf}
            >
              <X size={18} />
            </button>
          </div>
        )}

        {pdfBytes && (
          <div className="pdf-viewer">
            <div className="viewer-toolbar">
              <div className="viewer-file-name">
                <FileCheck2 size={18} />
                <strong>{selectedName}</strong>
                {pageCount > 0 && (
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
                    <input
                      className="page-number-input"
                      type="number"
                      min={1}
                      max={pageCount}
                      value={currentPage}
                      aria-label="Current PDF page"
                      onChange={(event) => {
                        const page = Number(event.currentTarget.value);
                        if (
                          Number.isInteger(page) &&
                          page >= 1 &&
                          page <= pageCount
                        ) {
                          setCurrentPage(page);
                        }
                      }}
                    />
                    <span>/ {pageCount}</span>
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
                )}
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
                  <span>{Math.round((zoom / 1.35) * 100)}%</span>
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
                    onClick={() => setRotation((value) => (value + 90) % 360)}
                  >
                    <RotateCw size={16} />
                  </button>
                </div>
              </div>
              <div className="viewer-actions">
                <button
                  className="secondary-button text-action-button"
                  disabled={isExtractingText}
                  onClick={() => void extractCurrentPageText()}
                  title="Extract selectable text from this page"
                >
                  {isExtractingText ? "Extracting…" : "Select text"}
                </button>
                <button
                  className="icon-button compact-button"
                  aria-label="Download PDF copy"
                  title="Download PDF copy"
                  onClick={downloadOriginal}
                >
                  <Download size={16} />
                </button>
                <button
                  className="icon-button"
                  aria-label="Close PDF"
                  onClick={clearPdf}
                >
                  <X size={18} />
                </button>
              </div>
            </div>
            <div className="document-search">
              <form
                className="document-search-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void searchDocument();
                }}
              >
                <Search size={16} />
                <input
                  ref={searchInputRef}
                  value={searchQuery}
                  onChange={(event) =>
                    setSearchQuery(event.currentTarget.value)
                  }
                  placeholder="Find text in this PDF…"
                  aria-label="Find text in this PDF"
                />
                <button
                  className="secondary-button"
                  type="submit"
                  disabled={!searchQuery.trim() || isSearching}
                >
                  {isSearching ? "Searching…" : "Find"}
                </button>
              </form>
              {searchError && (
                <p className="search-feedback" role="status">
                  {searchError}
                </p>
              )}
              {searchResults.length > 0 && (
                <div className="search-results" aria-live="polite">
                  <strong>
                    {searchResults.length} match
                    {searchResults.length === 1 ? "" : "es"}
                  </strong>
                  {searchResults.slice(0, 100).map((result, index) => (
                    <button
                      className="search-result"
                      key={`${result.page}-${index}`}
                      onClick={() => setCurrentPage(result.page)}
                    >
                      <span>Page {result.page}</span>
                      <small>{result.snippet}</small>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {showPageText && (
              <section
                className="page-text-panel"
                aria-label="Extracted page text"
              >
                <div className="page-text-heading">
                  <strong>Selectable text · Page {currentPage}</strong>
                  <div>
                    <button
                      className="secondary-button"
                      disabled={!pageText}
                      onClick={() => void copyCurrentPageText()}
                    >
                      Copy text
                    </button>
                    <button
                      className="icon-button compact-button"
                      aria-label="Close extracted text"
                      onClick={() => setShowPageText(false)}
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>
                <pre className="page-text-content">
                  {pageText || "No text content found on this page."}
                </pre>
              </section>
            )}
            <div className="viewer-body">
              <aside className="page-sidebar" aria-label="PDF navigation">
                {outlineEntries.length > 0 && (
                  <div className="outline-panel">
                    <button
                      className="outline-toggle"
                      onClick={() => setShowOutline((value) => !value)}
                      aria-expanded={showOutline}
                    >
                      {showOutline ? "Hide contents" : "Show contents"}
                      <span>{outlineEntries.length}</span>
                    </button>
                    {showOutline && (
                      <nav
                        className="outline-list"
                        aria-label="Document contents"
                      >
                        {outlineEntries.map((entry, index) => (
                          <button
                            key={`${entry.title}-${index}`}
                            className="outline-entry"
                            style={{ paddingLeft: 10 + entry.depth * 12 }}
                            disabled={entry.page === null}
                            onClick={() => {
                              if (entry.page) setCurrentPage(entry.page);
                            }}
                            title={entry.title}
                          >
                            {entry.title}
                          </button>
                        ))}
                      </nav>
                    )}
                  </div>
                )}
                <div className="page-thumbnails" ref={thumbnailContainerRef}>
                  {Array.from({ length: pageCount }, (_, index) => {
                    const page = index + 1;
                    return (
                      <button
                        className={
                          currentPage === page
                            ? "thumbnail-item active"
                            : "thumbnail-item"
                        }
                        key={page}
                        onClick={() => setCurrentPage(page)}
                        aria-label={`Go to page ${page}`}
                        aria-current={currentPage === page ? "page" : undefined}
                      >
                        <canvas
                          data-page={page}
                          ref={(node) => {
                            if (node) {
                              thumbnailCanvasRefs.current.set(page, node);
                            }
                            else thumbnailCanvasRefs.current.delete(page);
                          }}
                        />
                        <span>Page {page}</span>
                      </button>
                    );
                  })}
                </div>
              </aside>
              <div className="page-stage">
                <canvas
                  ref={canvasRef}
                  aria-label={`PDF page ${currentPage}`}
                />
              </div>
            </div>
          </div>
        )}

        {!pdfBytes && (
          <p className="privacy-note">
            Files are opened locally and are not uploaded.
          </p>
        )}
      </section>
      ) : (
        <section className="coming-soon-panel">
          <span className="eyebrow">PDF STUDIO WORKSPACE</span>
          <h1>{activeSection}</h1>
          <p>
            This workspace is being built. Its tools will be added with local
            processing and clear, undo-safe controls.
          </p>
          <button
            className="primary-button"
            onClick={() => setActiveSection("Home")}
          >
            Back to Home
          </button>
        </section>
      )}

      {pendingRelease && (
        <div className="update-modal-backdrop" role="presentation">
          <section
            className="update-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="update-modal-title"
          >
            <span className="update-modal-icon"><RefreshCw size={22} /></span>
            <h2 id="update-modal-title">PDF Studio update available</h2>
            <p>
              Version {pendingRelease.tag_name} is available. You are currently
              using version {installedVersion}.
            </p>
            {pendingRelease.body && (
              <details>
                <summary>What’s new</summary>
                <p>{pendingRelease.body}</p>
              </details>
            )}
            <div className="update-modal-actions">
              <button
                className="secondary-button"
                onClick={() => setPendingRelease(null)}
              >
                Later
              </button>
              <button
                className="primary-button"
                onClick={() => {
                  openReleaseInstaller(pendingRelease);
                  setPendingRelease(null);
                }}
              >
                Download update
                <ExternalLink size={14} />
              </button>
            </div>
          </section>
        </div>
      )}
      <footer>Offline-first · Private by design</footer>
        </main>
      </div>
    </div>
  );
}
