import { useEffect, useRef, useState } from "react";
import type { DragEvent } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  FileText,
  Loader2,
  UploadCloud,
  X,
} from "lucide-react";
import { convertFromPdf, documentToPdf, imageFilesToPdf } from "../../lib/convert/convert";
import type { OutputFile, WordLayout } from "../../lib/convert/convert";
import { baseName, extensionOf, inputKind } from "../../lib/convert/formats";
import type { FromPdfFormat } from "../../lib/convert/formats";
import { DEFAULT_IMAGE_OPTIONS, PAGE_SIZES } from "../../lib/convert/imagesToPdf";
import type { ImagePageOptions, Orientation, PageSizeName } from "../../lib/convert/imagesToPdf";
import { setDropHandler } from "../../lib/dropTarget";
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
import { FROM_PDF_TOOLS, OFFICE_FORMATS, TO_PDF_TOOLS } from "./convertTools";
import type { Badge, ConvertTool, FromPdfTool, ToPdfTool } from "./convertTools";

interface ConvertPageProps {
  /** The open document, offered as the source for "From PDF" tools. */
  activeDocument: PdfDocumentEntry | null;
  onOpenPdfs: (files: OpenedFile[]) => void;
  onBack: () => void;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

function FormatBadge({ badge }: { badge: Badge }) {
  return <span className={`format-badge tone-${badge.tone}`}>{badge.label}</span>;
}

function useOfficeStatus() {
  const [office, setOffice] = useState<OfficeStatus | "checking">("checking");
  useEffect(() => {
    let cancelled = false;
    getOfficeStatus()
      .then((value) => !cancelled && setOffice(value))
      .catch(() => !cancelled && setOffice(null));
    return () => {
      cancelled = true;
    };
  }, []);
  return office;
}

/** The Convert screen: every conversion as a tile; a tile opens its own simple workspace. */
export default function ConvertPage({ activeDocument, onOpenPdfs, onBack }: ConvertPageProps) {
  const [tool, setTool] = useState<ConvertTool | null>(null);
  const office = useOfficeStatus();
  const officeReady = office === "bundled" || office === "system";
  const officeMissing = office !== "checking" && !officeReady;

  const needsOffice = (candidate: ConvertTool) =>
    candidate.direction === "to"
      ? candidate.office
      : candidate.formats.every((format) => OFFICE_FORMATS.has(format.id));

  if (tool) {
    return (
      <section className="convert-page" key={tool.id}>
        <ToolWorkspace
          tool={tool}
          officeReady={officeReady}
          activeDocument={activeDocument}
          onOpenPdfs={onOpenPdfs}
          onBack={() => setTool(null)}
        />
      </section>
    );
  }

  const tile = (candidate: ConvertTool) => {
    const unavailable = needsOffice(candidate) && officeMissing;
    return (
      <button
        key={candidate.id}
        className="tool-tile"
        disabled={unavailable}
        onClick={() => setTool(candidate)}
      >
        <span className="tool-flow" aria-hidden="true">
          <FormatBadge badge={candidate.from} />
          <ArrowRight size={14} />
          <FormatBadge badge={candidate.to} />
        </span>
        <strong>{candidate.title}</strong>
        <span className="tool-description">{candidate.description}</span>
      </button>
    );
  };

  return (
    <section className="convert-page">
      <div className="convert-heading">
        <button className="back-button" onClick={onBack}>
          <ArrowLeft size={16} /> Back
        </button>
        <h1>Convert</h1>
        <p>Turn documents and pictures into PDFs, or PDFs into files you can edit.</p>
      </div>

      <div className="tool-group">
        <h2>Into PDF</h2>
        <div className="tool-grid">{TO_PDF_TOOLS.map(tile)}</div>
      </div>
      <div className="tool-group">
        <h2>From PDF</h2>
        <div className="tool-grid">{FROM_PDF_TOOLS.map(tile)}</div>
      </div>

      {officeMissing && (
        <p className="convert-note">
          {isDesktop()
            ? "Word, PowerPoint and Excel conversion is missing from this copy of PDF Studio. Reinstall it from the official download to bring it back."
            : "Word, PowerPoint and Excel conversion works in the PDF Studio app for Mac."}
        </p>
      )}
    </section>
  );
}

interface WorkspaceProps {
  tool: ConvertTool;
  officeReady: boolean;
  activeDocument: PdfDocumentEntry | null;
  onOpenPdfs: (files: OpenedFile[]) => void;
  onBack: () => void;
}

function ToolWorkspace(props: WorkspaceProps) {
  const { tool, onBack } = props;
  return (
    <div className="tool-workspace">
      <div className="convert-heading">
        <button className="back-button" onClick={onBack}>
          <ArrowLeft size={16} /> All conversions
        </button>
        <span className="tool-flow is-large" aria-hidden="true">
          <FormatBadge badge={tool.from} />
          <ArrowRight size={16} />
          <FormatBadge badge={tool.to} />
        </span>
        <h1>{tool.title}</h1>
        <p>{tool.description}</p>
      </div>
      {tool.direction === "to" ? (
        <ToPdfWorkspace {...props} tool={tool} />
      ) : (
        <FromPdfWorkspace {...props} tool={tool} />
      )}
    </div>
  );
}

/** Shared drop area: browser drag-and-drop here, desktop drops through the drop handler. */
function DropArea({
  title,
  hint,
  onChoose,
  onDropFiles,
  compact = false,
}: {
  title: string;
  hint: string;
  onChoose: () => void;
  onDropFiles: (files: File[]) => void;
  compact?: boolean;
}) {
  const [dragging, setDragging] = useState(false);
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const files = Array.from(event.dataTransfer.files);
    if (files.length) onDropFiles(files);
  };
  return (
    <div
      className={`tool-drop${dragging ? " is-dragging" : ""}${compact ? " is-compact" : ""}`}
      onDragEnter={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={(event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <UploadCloud size={compact ? 20 : 30} />
      <strong>{title}</strong>
      <span>{hint}</span>
      <button className="primary-button" onClick={onChoose}>
        Choose files
      </button>
    </div>
  );
}

function StatusLine({ busy, status, error }: { busy: boolean; status: string; error: string }) {
  if (!status && !error) return null;
  return (
    <p className={`tool-status${error ? " is-error" : ""}`} role="status">
      {busy ? <Loader2 size={15} className="spin" /> : error ? null : <CheckCircle2 size={15} />}
      {error || status}
    </p>
  );
}

function useTask() {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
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
  return { busy, status, error, setStatus, setError, run };
}

interface QueuedFile {
  id: number;
  name: string;
  bytes: Uint8Array;
}

let nextFileId = 1;

function ToPdfWorkspace({ tool, officeReady, onOpenPdfs }: WorkspaceProps & { tool: ToPdfTool }) {
  const task = useTask();
  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const [combine, setCombine] = useState(true);
  const [imageOptions, setImageOptions] = useState<ImagePageOptions>(DEFAULT_IMAGE_OPTIONS);
  const inputRef = useRef<HTMLInputElement>(null);
  const isImages = tool.id === "images-to-pdf";

  const accept = (files: OpenedFile[]) => {
    const fitting = files.filter((file) => tool.extensions.includes(extensionOf(file.name)));
    if (fitting.length < files.length) {
      task.setError(
        `Some files were left out: ${tool.title} takes ${tool.extensions
          .slice(0, 6)
          .map((extension) => `.${extension}`)
          .join(", ")} files.`,
      );
    } else {
      task.setError("");
    }
    setQueue((list) => [
      ...list,
      ...fitting.map((file) => ({ id: nextFileId++, name: file.name, bytes: file.bytes })),
    ]);
  };

  // Files dropped onto the desktop window come here while this tool is open.
  useEffect(() => {
    setDropHandler((paths) => {
      void Promise.all(
        paths.filter((path) => tool.extensions.includes(extensionOf(path))).map(readDocumentPath),
      ).then(accept, (failure: unknown) => task.setError(message(failure)));
    });
    return () => setDropHandler(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool]);

  const choose = async () => {
    if (!isDesktop()) {
      inputRef.current?.click();
      return;
    }
    try {
      const paths = await pickFilePaths([{ name: tool.title, extensions: tool.extensions }]);
      accept(await Promise.all(paths.map(readDocumentPath)));
    } catch (failure) {
      task.setError(message(failure));
    }
  };

  const move = (index: number, delta: number) =>
    setQueue((list) => {
      const next = [...list];
      const [item] = next.splice(index, 1);
      next.splice(Math.max(0, Math.min(next.length, index + delta)), 0, item);
      return next;
    });

  const convert = () =>
    task.run(async () => {
      const results: OutputFile[] = [];
      if (isImages) {
        if (combine || queue.length === 1) {
          const name = queue.length === 1 ? queue[0].name : "Images";
          results.push(await imageFilesToPdf(queue, imageOptions, `${baseName(name)}.pdf`));
        } else {
          for (const image of queue) {
            results.push(
              await imageFilesToPdf([image], imageOptions, `${baseName(image.name)}.pdf`),
            );
          }
        }
      } else {
        for (const [index, file] of queue.entries()) {
          task.setStatus(`Converting ${file.name} (${index + 1} of ${queue.length})…`);
          results.push(
            inputKind(file.name) === "image"
              ? await imageFilesToPdf([file], imageOptions, `${baseName(file.name)}.pdf`)
              : await documentToPdf(file.bytes, file.name),
          );
        }
      }
      onOpenPdfs(results.map((result) => ({ ...result, path: null })));
      setQueue([]);
      return "";
    });

  const blocked = tool.office && !officeReady;

  return (
    <div className="tool-body">
      {queue.length === 0 ? (
        <DropArea
          title={isImages ? "Drop pictures here" : "Drop files here"}
          hint={`${tool.extensions
            .slice(0, 5)
            .map((extension) => `.${extension}`)
            .join("  ")}${tool.extensions.length > 5 ? "  …" : ""}`}
          onChoose={() => void choose()}
          onDropFiles={(files) => void Promise.all(files.map(readAnyBrowserFile)).then(accept)}
        />
      ) : (
        <div className="tool-files">
          <ol>
            {queue.map((file, index) => (
              <li key={file.id}>
                <FileText size={16} />
                <span className="tool-file-name" title={file.name}>
                  {file.name}
                </span>
                {queue.length > 1 && (
                  <>
                    <button
                      className="tool-button"
                      aria-label={`Move ${file.name} up`}
                      disabled={task.busy || index === 0}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowUp size={15} />
                    </button>
                    <button
                      className="tool-button"
                      aria-label={`Move ${file.name} down`}
                      disabled={task.busy || index === queue.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDown size={15} />
                    </button>
                  </>
                )}
                <button
                  className="tool-button"
                  aria-label={`Remove ${file.name}`}
                  disabled={task.busy}
                  onClick={() => setQueue((list) => list.filter((item) => item.id !== file.id))}
                >
                  <X size={15} />
                </button>
              </li>
            ))}
          </ol>
          <button className="link-button" disabled={task.busy} onClick={() => void choose()}>
            Add more files
          </button>
        </div>
      )}

      {isImages && queue.length > 0 && (
        <div className="tool-options">
          {queue.length > 1 && (
            <label className="tool-check">
              <input
                type="checkbox"
                checked={combine}
                onChange={(event) => setCombine(event.target.checked)}
              />
              Put all pictures in one PDF, in this order
            </label>
          )}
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
              <option value="fit">Same as the picture</option>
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
                  <option value="auto">Match each picture</option>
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
      )}

      <StatusLine busy={task.busy} status={task.status} error={task.error} />

      <div className="tool-actions">
        <button
          className="primary-button"
          disabled={task.busy || queue.length === 0 || blocked}
          onClick={() => void convert()}
        >
          {task.busy
            ? "Converting…"
            : queue.length > 1 && !(isImages && combine)
              ? `Convert ${queue.length} files`
              : "Convert to PDF"}
        </button>
      </div>

      <input
        ref={inputRef}
        className="file-input"
        type="file"
        multiple
        accept={tool.extensions.map((extension) => `.${extension}`).join(",")}
        aria-label={`Choose files for ${tool.title}`}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          void Promise.all(files.map(readAnyBrowserFile)).then(accept);
        }}
      />
    </div>
  );
}

function FromPdfWorkspace({
  tool,
  officeReady,
  activeDocument,
}: WorkspaceProps & { tool: FromPdfTool }) {
  const task = useTask();
  const [source, setSource] = useState<OpenedFile | null>(null);
  const [format, setFormat] = useState<FromPdfFormat>(tool.formats[0].id);
  const [layout, setLayout] = useState<WordLayout>("flow");
  const [dpi, setDpi] = useState(150);
  const inputRef = useRef<HTMLInputElement>(null);

  const usingOpenDocument = !source && activeDocument !== null;
  const current: OpenedFile | null =
    source ??
    (activeDocument
      ? { name: activeDocument.name, path: activeDocument.path, bytes: activeDocument.bytes }
      : null);

  useEffect(() => {
    setDropHandler((paths) => {
      const pdf = paths.find((path) => extensionOf(path) === "pdf");
      if (pdf) {
        readPdfPath(pdf).then(setSource, (failure: unknown) => task.setError(message(failure)));
      }
    });
    return () => setDropHandler(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const choose = async () => {
    if (!isDesktop()) {
      inputRef.current?.click();
      return;
    }
    try {
      const [path] = await pickPdfPaths(false);
      if (path) setSource(await readPdfPath(path));
    } catch (failure) {
      task.setError(message(failure));
    }
  };

  const saveOutputs = async (outputs: OutputFile[]): Promise<string> => {
    if (outputs.length === 1) {
      const [output] = outputs;
      const extension = extensionOf(output.name);
      const saved = await saveBytes(output.bytes, output.name, {
        name: tool.formats.find((item) => item.id === format)?.label ?? extension,
        extensions: [extension],
      });
      return saved ? `Saved ${output.name}` : "";
    }
    if (!isDesktop()) {
      outputs.forEach((output, index) =>
        setTimeout(() => downloadBytes(output.bytes, output.name), index * 250),
      );
      return `Downloading ${outputs.length} pictures`;
    }
    task.setStatus("Choose a folder for the pictures…");
    const folder = await pickFolder();
    if (!folder) return "";
    for (const [index, output] of outputs.entries()) {
      task.setStatus(`Saving ${index + 1} of ${outputs.length}…`);
      await writeFileAt(joinPath(folder, output.name), output.bytes);
    }
    return `Saved ${outputs.length} pictures to ${folder}`;
  };

  const convert = () =>
    task.run(async () => {
      if (!current) throw new Error("Choose a PDF first.");
      let bytes = current.bytes;
      // Annotations drawn in Edit mode are part of the conversion.
      if (usingOpenDocument && activeDocument && activeDocument.annotations.length > 0) {
        bytes = await runPdfOperation("applyAnnotations", bytes, activeDocument.annotations);
      }
      const outputs = await convertFromPdf(
        bytes,
        current.name,
        format,
        { dpi, wordLayout: layout },
        task.setStatus,
      );
      return saveOutputs(outputs);
    });

  const blocked = OFFICE_FORMATS.has(format) && !officeReady;
  const isWord = format === "docx" || format === "odt";
  const isImages = format === "png" || format === "jpg";

  return (
    <div className="tool-body">
      {current ? (
        <div className="tool-source">
          <span className="tool-source-icon">
            <FileText size={20} />
          </span>
          <span className="tool-source-name">
            <strong title={current.name}>{current.name}</strong>
            <span>{usingOpenDocument ? "The PDF you have open" : "Chosen PDF"}</span>
          </span>
          <button className="secondary-button" disabled={task.busy} onClick={() => void choose()}>
            Use another PDF
          </button>
        </div>
      ) : (
        <DropArea
          title="Drop a PDF here"
          hint=".pdf"
          onChoose={() => void choose()}
          onDropFiles={(files) => {
            const pdf = files.find((file) => extensionOf(file.name) === "pdf");
            if (pdf) void readAnyBrowserFile(pdf).then(setSource);
          }}
        />
      )}

      {(tool.formats.length > 1 || isWord || isImages) && (
        <div className="tool-options">
          {tool.formats.length > 1 && (
            <div className="segmented" role="radiogroup" aria-label="Save as">
              {tool.formats.map((item) => (
                <button
                  key={item.id}
                  role="radio"
                  aria-checked={format === item.id}
                  onClick={() => setFormat(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
          {isWord && (
            <div className="segmented" role="radiogroup" aria-label="Layout">
              <button
                role="radio"
                aria-checked={layout === "flow"}
                onClick={() => setLayout("flow")}
              >
                Editable
              </button>
              <button
                role="radio"
                aria-checked={layout === "exact"}
                onClick={() => setLayout("exact")}
              >
                Exact layout
              </button>
            </div>
          )}
          {isImages && (
            <div className="segmented" role="radiogroup" aria-label="Resolution">
              {[
                [72, "Screen"],
                [150, "Standard"],
                [300, "Print"],
              ].map(([value, label]) => (
                <button
                  key={value}
                  role="radio"
                  aria-checked={dpi === value}
                  onClick={() => setDpi(Number(value))}
                >
                  {label} · {value} dpi
                </button>
              ))}
            </div>
          )}
          {isWord && (
            <p className="tool-hint">
              {layout === "flow"
                ? "Paragraphs, headings, lists, tables and pictures you can edit like any document."
                : "Every line stays exactly where it was, in its own text box. Harder to edit."}
            </p>
          )}
        </div>
      )}

      <StatusLine busy={task.busy} status={task.status} error={task.error} />

      <div className="tool-actions">
        <button
          className="primary-button"
          disabled={task.busy || !current || blocked}
          onClick={() => void convert()}
        >
          {task.busy ? "Converting…" : `Convert to ${tool.to.label}`}
        </button>
      </div>

      <input
        ref={inputRef}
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
  );
}
