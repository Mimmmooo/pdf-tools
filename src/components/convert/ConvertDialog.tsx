import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  FileImage,
  FileText,
  FileType,
  Loader2,
  Plus,
  Presentation,
  Sheet,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { convertFromPdf, documentToPdf, imageFilesToPdf } from "../../lib/convert/convert";
import type { OutputFile, WordLayout } from "../../lib/convert/convert";
import {
  baseName,
  FROM_PDF_OPTIONS,
  IMAGE_EXTENSIONS,
  inputKind,
  OFFICE_EXTENSIONS,
  TO_PDF_FILTERS,
} from "../../lib/convert/formats";
import type { FromPdfFormat } from "../../lib/convert/formats";
import { DEFAULT_IMAGE_OPTIONS, PAGE_SIZES } from "../../lib/convert/imagesToPdf";
import type { ImagePageOptions, Orientation, PageSizeName } from "../../lib/convert/imagesToPdf";
import { logError } from "../../lib/log";
import { runPdfOperation } from "../../lib/pdfOperationsClient";
import {
  downloadBytes,
  getOfficeStatus,
  isDesktop,
  joinPath,
  pickFilePaths,
  pickFolder,
  pickPdfPaths,
  readAnyBrowserFile,
  readDocumentPath,
  readPdfPath,
  saveBytes,
  writeFileAt,
} from "../../lib/platform";
import type { OfficeStatus, OpenedFile } from "../../lib/platform";
import type { PdfDocumentEntry } from "../../store/documentStore";

export type ConvertTab = "to" | "from";

interface ConvertDialogProps {
  initialTab: ConvertTab;
  /** The open document, offered as the source for "From PDF". */
  activeDocument: PdfDocumentEntry | null;
  onOpenPdfs: (files: OpenedFile[]) => void;
  onClose: () => void;
}

interface QueuedFile {
  id: number;
  name: string;
  bytes: Uint8Array;
}

let nextFileId = 1;

const FORMAT_ICONS: Record<FromPdfFormat, LucideIcon> = {
  docx: FileText,
  odt: FileText,
  pptx: Presentation,
  xlsx: Sheet,
  png: FileImage,
  jpg: FileImage,
  txt: FileType,
  md: FileType,
  html: FileType,
};

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Convert documents and images to PDF, or a PDF to other formats. */
export default function ConvertDialog({
  initialTab,
  activeDocument,
  onOpenPdfs,
  onClose,
}: ConvertDialogProps) {
  const [tab, setTab] = useState<ConvertTab>(initialTab);
  const [office, setOffice] = useState<OfficeStatus | "checking">("checking");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  // To PDF
  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const [combineImages, setCombineImages] = useState(true);
  const [imageOptions, setImageOptions] = useState<ImagePageOptions>(DEFAULT_IMAGE_OPTIONS);
  const toInputRef = useRef<HTMLInputElement>(null);

  // From PDF
  const [source, setSource] = useState<OpenedFile | null>(null);
  const [format, setFormat] = useState<FromPdfFormat>("docx");
  const [dpi, setDpi] = useState(150);
  const [wordLayout, setWordLayout] = useState<WordLayout>("flow");
  const fromInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    getOfficeStatus()
      .then((value) => !cancelled && setOffice(value))
      .catch(() => !cancelled && setOffice(null));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onClose]);

  const officeReady = office === "bundled" || office === "system";

  // Without LibreOffice, start on a format that works.
  useEffect(() => {
    if (office !== "checking" && !officeReady) {
      setFormat((current) =>
        FROM_PDF_OPTIONS.find((option) => option.id === current)?.office ? "png" : current,
      );
    }
  }, [office, officeReady]);

  const run = async (task: () => Promise<string>) => {
    setBusy(true);
    setError("");
    setStatus("Working…");
    try {
      setStatus(await task());
    } catch (failure) {
      logError("Conversion failed:", failure);
      setStatus("");
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  };

  // ---- To PDF ----

  const addFiles = (files: OpenedFile[]) => {
    const accepted = files.filter((file) => inputKind(file.name) !== "unsupported");
    if (accepted.length < files.length) setError("Some files are not documents or images.");
    setQueue((list) => [
      ...list,
      ...accepted.map((file) => ({ id: nextFileId++, name: file.name, bytes: file.bytes })),
    ]);
  };

  const chooseToFiles = async () => {
    if (!isDesktop()) {
      toInputRef.current?.click();
      return;
    }
    try {
      const paths = await pickFilePaths(TO_PDF_FILTERS);
      addFiles(await Promise.all(paths.map(readDocumentPath)));
    } catch (failure) {
      setError(message(failure));
    }
  };

  const move = (index: number, delta: number) =>
    setQueue((list) => {
      const next = [...list];
      const [item] = next.splice(index, 1);
      next.splice(Math.max(0, Math.min(next.length, index + delta)), 0, item);
      return next;
    });

  const images = queue.filter((file) => inputKind(file.name) === "image");
  const documents = queue.filter((file) => inputKind(file.name) === "office");
  const pdfs = queue.filter((file) => inputKind(file.name) === "pdf");

  const convertToPdf = () =>
    run(async () => {
      const results: OutputFile[] = [];
      for (const [index, file] of documents.entries()) {
        setStatus(`Converting ${file.name} (${index + 1} of ${documents.length})…`);
        results.push(await documentToPdf(file.bytes, file.name));
      }
      if (images.length > 0) {
        setStatus("Creating PDF from images…");
        if (combineImages) {
          const name = images.length === 1 ? images[0].name : "Images";
          results.push(await imageFilesToPdf(images, imageOptions, `${baseName(name)}.pdf`));
        } else {
          for (const image of images) {
            results.push(
              await imageFilesToPdf([image], imageOptions, `${baseName(image.name)}.pdf`),
            );
          }
        }
      }
      // PDFs in the list are already PDFs: they simply open.
      results.push(...pdfs.map((file) => ({ name: file.name, bytes: file.bytes })));
      onOpenPdfs(results.map((result) => ({ ...result, path: null })));
      setQueue([]);
      onClose();
      return "";
    });

  // ---- From PDF ----

  const fromSource: OpenedFile | null =
    source ??
    (activeDocument
      ? { name: activeDocument.name, path: activeDocument.path, bytes: activeDocument.bytes }
      : null);

  const chooseFromFile = async () => {
    if (!isDesktop()) {
      fromInputRef.current?.click();
      return;
    }
    try {
      const [path] = await pickPdfPaths(false);
      if (path) setSource(await readPdfPath(path));
    } catch (failure) {
      setError(message(failure));
    }
  };

  const selected = FROM_PDF_OPTIONS.find((option) => option.id === format)!;

  const saveOutputs = async (outputs: OutputFile[]): Promise<string> => {
    if (outputs.length === 1) {
      const [output] = outputs;
      const extension = output.name.split(".").pop() ?? "";
      const saved = await saveBytes(output.bytes, output.name, {
        name: selected.label,
        extensions: [extension],
      });
      return saved ? `Saved ${output.name}.` : "";
    }
    if (!isDesktop()) {
      outputs.forEach((output, index) =>
        setTimeout(() => downloadBytes(output.bytes, output.name), index * 250),
      );
      return `Downloading ${outputs.length} files.`;
    }
    setStatus("Choose a folder for the images…");
    const folder = await pickFolder();
    if (!folder) return "";
    for (const [index, output] of outputs.entries()) {
      setStatus(`Saving ${index + 1} of ${outputs.length}…`);
      await writeFileAt(joinPath(folder, output.name), output.bytes);
    }
    return `Saved ${outputs.length} images to ${folder}.`;
  };

  const convertPdf = () =>
    run(async () => {
      if (!fromSource) throw new Error("Choose a PDF first.");
      let bytes = fromSource.bytes;
      // Annotations drawn in Edit mode are part of the conversion.
      if (!source && activeDocument && activeDocument.annotations.length > 0) {
        bytes = await runPdfOperation("applyAnnotations", bytes, activeDocument.annotations);
      }
      const outputs = await convertFromPdf(
        bytes,
        fromSource.name,
        format,
        { dpi, wordLayout },
        setStatus,
      );
      return saveOutputs(outputs);
    });

  const officeNote =
    office === "checking"
      ? null
      : !isDesktop()
        ? "Word, PowerPoint and Excel conversions work in the PDF Studio desktop app."
        : !officeReady
          ? "The document converter is missing from this copy of PDF Studio, so Word, PowerPoint and Excel conversions are off. Reinstall PDF Studio from the official download to restore it."
          : null;

  return (
    <div className="modal-backdrop" role="presentation">
      <div className="modal convert-dialog" role="dialog" aria-modal="true" aria-label="Convert">
        <div className="convert-header">
          <h2>Convert</h2>
          <div className="mode-switch" role="tablist" aria-label="Direction">
            <button
              role="tab"
              aria-selected={tab === "to"}
              disabled={busy}
              onClick={() => setTab("to")}
            >
              To PDF
            </button>
            <button
              role="tab"
              aria-selected={tab === "from"}
              disabled={busy}
              onClick={() => setTab("from")}
            >
              PDF to…
            </button>
          </div>
          <button
            className="tool-button convert-close"
            aria-label="Close"
            disabled={busy}
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        {tab === "to" ? (
          <div className="convert-body">
            <p className="convert-intro">
              Word, PowerPoint, Excel, OpenDocument, text and image files. Each document becomes its
              own PDF and opens in a new tab.
            </p>

            <div className="convert-files">
              {queue.length === 0 ? (
                <button className="convert-empty" onClick={() => void chooseToFiles()}>
                  <Plus size={20} />
                  <span>Choose files</span>
                </button>
              ) : (
                <ol>
                  {queue.map((file, index) => (
                    <li key={file.id}>
                      <span className={`convert-kind is-${inputKind(file.name)}`}>
                        {file.name.split(".").pop()}
                      </span>
                      <span className="convert-name" title={file.name}>
                        {file.name}
                      </span>
                      <button
                        className="tool-button"
                        aria-label={`Move ${file.name} up`}
                        disabled={busy || index === 0}
                        onClick={() => move(index, -1)}
                      >
                        <ArrowUp size={15} />
                      </button>
                      <button
                        className="tool-button"
                        aria-label={`Move ${file.name} down`}
                        disabled={busy || index === queue.length - 1}
                        onClick={() => move(index, 1)}
                      >
                        <ArrowDown size={15} />
                      </button>
                      <button
                        className="tool-button"
                        aria-label={`Remove ${file.name}`}
                        disabled={busy}
                        onClick={() =>
                          setQueue((list) => list.filter((item) => item.id !== file.id))
                        }
                      >
                        <X size={15} />
                      </button>
                    </li>
                  ))}
                </ol>
              )}
              {queue.length > 0 && (
                <button
                  className="link-button"
                  disabled={busy}
                  onClick={() => void chooseToFiles()}
                >
                  + Add more files
                </button>
              )}
            </div>

            {images.length > 0 && (
              <fieldset className="convert-options">
                <legend>Images</legend>
                {images.length > 1 && (
                  <label className="convert-check">
                    <input
                      type="checkbox"
                      checked={combineImages}
                      onChange={(event) => setCombineImages(event.target.checked)}
                    />
                    Put all images in one PDF (in the order above)
                  </label>
                )}
                <div className="convert-row">
                  <label>
                    Page size
                    <select
                      value={imageOptions.pageSize}
                      onChange={(event) =>
                        setImageOptions((options) => ({
                          ...options,
                          pageSize: event.target.value as PageSizeName | "fit",
                        }))
                      }
                    >
                      <option value="fit">Same as image</option>
                      {Object.entries(PAGE_SIZES).map(([id, size]) => (
                        <option key={id} value={id}>
                          {size.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {imageOptions.pageSize !== "fit" && (
                    <>
                      <label>
                        Orientation
                        <select
                          value={imageOptions.orientation}
                          onChange={(event) =>
                            setImageOptions((options) => ({
                              ...options,
                              orientation: event.target.value as Orientation,
                            }))
                          }
                        >
                          <option value="auto">Automatic</option>
                          <option value="portrait">Portrait</option>
                          <option value="landscape">Landscape</option>
                        </select>
                      </label>
                      <label>
                        Margin
                        <select
                          value={imageOptions.margin}
                          onChange={(event) =>
                            setImageOptions((options) => ({
                              ...options,
                              margin: Number(event.target.value),
                            }))
                          }
                        >
                          <option value={0}>None</option>
                          <option value={12}>Small</option>
                          <option value={24}>Normal</option>
                          <option value={48}>Large</option>
                        </select>
                      </label>
                    </>
                  )}
                </div>
              </fieldset>
            )}

            {documents.length > 0 && officeNote && <p className="convert-warning">{officeNote}</p>}
          </div>
        ) : (
          <div className="convert-body">
            <div className="convert-source">
              <span>
                From <strong>{fromSource ? fromSource.name : "no PDF chosen"}</strong>
              </span>
              <button className="link-button" disabled={busy} onClick={() => void chooseFromFile()}>
                {fromSource ? "Choose another PDF" : "Choose a PDF"}
              </button>
            </div>

            <div className="convert-formats" role="radiogroup" aria-label="Convert to">
              {FROM_PDF_OPTIONS.map((option) => {
                const Icon = FORMAT_ICONS[option.id];
                const disabled = busy || (option.office && !officeReady);
                return (
                  <button
                    key={option.id}
                    role="radio"
                    aria-checked={format === option.id}
                    className="convert-format"
                    disabled={disabled}
                    title={option.description}
                    onClick={() => setFormat(option.id)}
                  >
                    <Icon size={18} />
                    <strong>{option.label}</strong>
                    <span>.{option.extension}</span>
                  </button>
                );
              })}
            </div>
            <p className="convert-intro">{selected.description}</p>

            {(format === "docx" || format === "odt") && (
              <div className="convert-row">
                <label>
                  Layout
                  <select
                    value={wordLayout}
                    onChange={(event) => setWordLayout(event.target.value as WordLayout)}
                  >
                    <option value="flow">Editable – keeps fonts, headings, tables, pictures</option>
                    <option value="exact">Exact – every line where it was (hard to edit)</option>
                  </select>
                </label>
              </div>
            )}

            {selected.perPage && (
              <div className="convert-row">
                <label>
                  Resolution
                  <select value={dpi} onChange={(event) => setDpi(Number(event.target.value))}>
                    <option value={72}>Screen (72 dpi)</option>
                    <option value={150}>Standard (150 dpi)</option>
                    <option value={300}>Print (300 dpi)</option>
                  </select>
                </label>
              </div>
            )}

            {officeNote && <p className="convert-warning">{officeNote}</p>}
          </div>
        )}

        {(status || error) && (
          <p className={`convert-status${error ? " is-error" : ""}`} role="status">
            {busy && <Loader2 size={14} className="spin" />}
            {error || status}
          </p>
        )}

        <div className="modal-actions">
          <span className="modal-spacer" />
          <button className="secondary-button" disabled={busy} onClick={onClose}>
            Close
          </button>
          {tab === "to" ? (
            <button
              className="primary-button compact"
              disabled={busy || queue.length === 0 || (documents.length > 0 && !officeReady)}
              onClick={() => void convertToPdf()}
            >
              Convert to PDF
            </button>
          ) : (
            <button
              className="primary-button compact"
              disabled={busy || !fromSource || (selected.office && !officeReady)}
              onClick={() => void convertPdf()}
            >
              Convert
            </button>
          )}
        </div>

        <input
          ref={toInputRef}
          className="file-input"
          type="file"
          multiple
          accept={[...OFFICE_EXTENSIONS, ...IMAGE_EXTENSIONS].map((ext) => `.${ext}`).join(",")}
          aria-label="Choose files to convert"
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            void Promise.all(files.map(readAnyBrowserFile)).then(addFiles);
          }}
        />
        <input
          ref={fromInputRef}
          className="file-input"
          type="file"
          accept=".pdf,application/pdf"
          aria-label="Choose a PDF to convert"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void readAnyBrowserFile(file).then(setSource);
          }}
        />
      </div>
    </div>
  );
}
