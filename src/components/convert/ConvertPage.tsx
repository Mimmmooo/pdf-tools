import { useEffect, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { ArrowDown, ArrowLeft, ArrowUp, FileText, X } from "lucide-react";
import {
  basicDocumentToPdf,
  convertFromPdf,
  documentToPdf,
  imageFilesToPdf,
} from "../../lib/convert/convert";
import type { OutputFile, WordLayout } from "../../lib/convert/convert";
import { baseName, extensionOf, inputKind } from "../../lib/convert/formats";
import { PAGE_IMAGE_FORMATS } from "../../lib/convert/formats";
import type { PageImageFormat } from "../../lib/convert/formats";
import { DEFAULT_IMAGE_OPTIONS, PAGE_SIZES } from "../../lib/convert/imagesToPdf";
import type { ImagePageOptions, Orientation, PageSizeName } from "../../lib/convert/imagesToPdf";
import type { ScanStyle } from "../../lib/pictures/scanPhoto";
import { SQUEEZES } from "../../lib/pdf/compressPdf";
import type { Squeeze } from "../../lib/pdf/compressPdf";
import { canWriteWebp, suggestImageFormat } from "../../lib/convert/pdfExport";
import { setDropHandler } from "../../lib/dropTarget";
import { runPdfOperation } from "../../lib/pdfOperationsClient";
import {
  downloadBytes,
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
import type { OpenedFile } from "../../lib/platform";
import {
  selectConverterMissing,
  selectConverterReady,
  useConverterStore,
} from "../../store/converterStore";
import type { PdfDocumentEntry } from "../../store/documentStore";
import { FROM_PDF_TARGETS, IMAGE_FORMATS, OFFICE_FORMATS, TO_PDF_TOOLS } from "./convertTools";
import type { FromPdfId, FromPdfTarget, SourceId, ToPdfTool } from "./convertTools";
import { DropArea, StatusLine } from "./shared";
import ConverterNote from "./ConverterNote";
import { message, useTask } from "./useTask";
import { loadAnnotationFonts } from "../../lib/systemFonts";

interface ConvertPageProps {
  /** The open document, offered as the source for "From PDF" tools. */
  activeDocument: PdfDocumentEntry | null;
  onOpenPdfs: (files: OpenedFile[]) => void;
  onBack: () => void;
}

type Direction = "from" | "to";

/** The Convert screen: pick a format, then the files. */
export default function ConvertPage({ activeDocument, onOpenPdfs, onBack }: ConvertPageProps) {
  const [direction, setDirection] = useState<Direction>(activeDocument ? "from" : "to");
  const [sourceId, setSourceId] = useState<SourceId>("word");
  const [format, setFormat] = useState<FromPdfId>("docx");
  const officeReady = useConverterStore(selectConverterReady);
  const officeMissing = useConverterStore(selectConverterMissing);

  const tool = TO_PDF_TOOLS.find((item) => item.id === sourceId) ?? TO_PDF_TOOLS[0];
  const target = FROM_PDF_TARGETS.find((item) => item.id === format) ?? FROM_PDF_TARGETS[0];
  const fromPdf = direction === "from";

  return (
    <section className="convert-page">
      <div className="convert-heading">
        <button className="back-button icon-only" aria-label="Back" onClick={onBack}>
          <ArrowLeft size={18} />
        </button>
        <h1>Convert</h1>
        <p>Turn a PDF into a document you can edit, or turn other files into a PDF.</p>
      </div>

      <div className="segmented convert-direction" role="radiogroup" aria-label="Direction">
        <button role="radio" aria-checked={fromPdf} onClick={() => setDirection("from")}>
          From PDF
        </button>
        <button role="radio" aria-checked={!fromPdf} onClick={() => setDirection("to")}>
          To PDF
        </button>
      </div>

      <div
        className="format-grid"
        key={direction}
        role="radiogroup"
        aria-label={fromPdf ? "Convert the PDF to" : "Files to convert to PDF"}
      >
        {fromPdf
          ? FROM_PDF_TARGETS.map((item) => (
              <FormatTile
                key={item.id}
                icon={item.icon}
                label={item.label}
                detail={item.extension}
                chosen={item.id === target.id}
                onChoose={() => setFormat(item.id)}
              />
            ))
          : TO_PDF_TOOLS.map((item) => (
              <FormatTile
                key={item.id}
                icon={item.icon}
                label={item.label}
                detail={item.extensions
                  .slice(0, 3)
                  .map((extension) => `.${extension}`)
                  .join(" ")}
                chosen={item.id === tool.id}
                onChoose={() => setSourceId(item.id)}
              />
            ))}
      </div>

      <div className="tool-workspace convert-panel">
        <header>
          <h2>{fromPdf ? target.title : tool.title}</h2>
          <p>{fromPdf ? target.description : tool.description}</p>
        </header>
        {fromPdf ? (
          <FromPdfWorkspace
            target={target}
            officeReady={officeReady}
            officeMissing={officeMissing}
            activeDocument={activeDocument}
          />
        ) : tool.office && officeMissing && !tool.basic ? (
          <ConverterNote task={tool.title}>
            {`${tool.title} needs LibreOffice, which is not installed.`}
          </ConverterNote>
        ) : (
          <ToPdfWorkspace
            key={tool.id}
            tool={tool}
            officeReady={officeReady}
            onOpenPdfs={onOpenPdfs}
          />
        )}
      </div>
    </section>
  );
}

function FormatTile({
  icon: Icon,
  label,
  detail,
  chosen,
  onChoose,
}: {
  icon: LucideIcon;
  label: string;
  detail: string;
  chosen: boolean;
  onChoose: () => void;
}) {
  return (
    <button className="format-tile" role="radio" aria-checked={chosen} onClick={onChoose}>
      <span className="tool-icon" aria-hidden="true">
        <Icon size={19} />
      </span>
      <strong>{label}</strong>
      <span className="format-detail">{detail}</span>
    </button>
  );
}

interface QueuedFile {
  id: number;
  name: string;
  bytes: Uint8Array;
}

let nextFileId = 1;

interface ToPdfWorkspaceProps {
  tool: ToPdfTool;
  officeReady: boolean;
  onOpenPdfs: (files: OpenedFile[]) => void;
}

function ToPdfWorkspace({ tool, officeReady, onOpenPdfs }: ToPdfWorkspaceProps) {
  const task = useTask();
  // Without LibreOffice, tools that have a basic conversion use it.
  const basic = tool.office && !officeReady && tool.basic !== undefined;
  const extensions = (basic && tool.basic?.extensions) || tool.extensions;
  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const [combine, setCombine] = useState(true);
  const [searchable, setSearchable] = useState(true);
  const [imageOptions, setImageOptions] = useState<ImagePageOptions>(DEFAULT_IMAGE_OPTIONS);
  /** Photos of pages made to look like scans, in this style. */
  const [scan, setScan] = useState<ScanStyle | "off">("off");
  const inputRef = useRef<HTMLInputElement>(null);
  const isImages = tool.id === "images";

  const accept = (files: OpenedFile[]) => {
    const fitting = files.filter((file) => extensions.includes(extensionOf(file.name)));
    if (fitting.length < files.length) {
      task.setError(
        `Some files were left out: ${tool.title} takes ${extensions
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
        paths.filter((path) => extensions.includes(extensionOf(path))).map(readDocumentPath),
      ).then(accept, (failure: unknown) => task.setError(message(failure)));
    });
    return () => setDropHandler(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool, basic]);

  const choose = async () => {
    if (!isDesktop()) {
      inputRef.current?.click();
      return;
    }
    try {
      const paths = await pickFilePaths([{ name: tool.title, extensions: extensions }]);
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
      const reading = searchable ? { progress: task.setStatus } : undefined;
      const scanStyle = scan === "off" ? undefined : scan;
      if (isImages) {
        if (combine || queue.length === 1) {
          const name = queue.length === 1 ? queue[0].name : "Images";
          results.push(
            await imageFilesToPdf(queue, imageOptions, `${baseName(name)}.pdf`, reading, scanStyle),
          );
        } else {
          for (const image of queue) {
            results.push(
              await imageFilesToPdf(
                [image],
                imageOptions,
                `${baseName(image.name)}.pdf`,
                reading,
                scanStyle,
              ),
            );
          }
        }
      } else {
        for (const [index, file] of queue.entries()) {
          task.setStatus(`Converting ${file.name} (${index + 1} of ${queue.length})…`);
          results.push(
            inputKind(file.name) === "image"
              ? await imageFilesToPdf([file], imageOptions, `${baseName(file.name)}.pdf`, reading)
              : basic
                ? await basicDocumentToPdf(file.bytes, file.name)
                : await documentToPdf(file.bytes, file.name),
          );
        }
      }
      onOpenPdfs(results.map((result) => ({ ...result, path: null })));
      setQueue([]);
      return "";
    });

  return (
    <div className="tool-body">
      {basic && tool.basic && (
        <ConverterNote
          task={tool.title}
        >{`Basic conversion. ${tool.basic.description}`}</ConverterNote>
      )}
      {queue.length === 0 ? (
        <DropArea
          title={isImages ? "Drop pictures here" : "Drop files here"}
          hint={`${extensions
            .slice(0, 5)
            .map((extension) => `.${extension}`)
            .join("  ")}${extensions.length > 5 ? "  …" : ""}`}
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
          <label className="tool-check">
            <input
              type="checkbox"
              checked={searchable}
              onChange={(event) => setSearchable(event.target.checked)}
            />
            Make the text in pictures selectable
          </label>
          <label>
            Photos of pages
            <select
              value={scan}
              onChange={(event) => setScan(event.target.value as ScanStyle | "off")}
            >
              <option value="off">Keep as they are</option>
              <option value="color">Clean scan, in colour</option>
              <option value="gray">Clean scan, in grey</option>
              <option value="bw">Clean scan, black and white</option>
            </select>
          </label>
          {scan !== "off" && (
            <p className="tool-hint">
              Each page is cut out of what it lies on, made straight, and its shadows are taken
              away.
            </p>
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
          disabled={task.busy || queue.length === 0}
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
        accept={extensions.map((extension) => `.${extension}`).join(",")}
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

/** A file size such as "4.2 MB". */
function sizeText(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

interface FromPdfWorkspaceProps {
  target: FromPdfTarget;
  officeReady: boolean;
  officeMissing: boolean;
  activeDocument: PdfDocumentEntry | null;
}

function FromPdfWorkspace({
  target,
  officeReady,
  officeMissing,
  activeDocument,
}: FromPdfWorkspaceProps) {
  const task = useTask();
  const [source, setSource] = useState<OpenedFile | null>(null);
  const [imageFormat, setImageFormat] = useState<PageImageFormat | "auto">("auto");
  /** The format that suits the PDF, for "auto"; null while looking. */
  const [suggested, setSuggested] = useState<"png" | "jpg" | null>(null);
  const [webp] = useState(canWriteWebp);
  const [layout, setLayout] = useState<WordLayout>("flow");
  const [dpi, setDpi] = useState(150);
  const [squeeze, setSqueeze] = useState<Squeeze>("balanced");
  const [somePages, setSomePages] = useState(false);
  /** The pages to convert, such as "1-5, 8", with `somePages`. */
  const [selection, setSelection] = useState("");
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

  const isImages = target.id === "images";
  const currentBytes = current?.bytes;
  useEffect(() => {
    setSuggested(null);
    if (!isImages || !currentBytes) return;
    let cancelled = false;
    suggestImageFormat(currentBytes).then(
      (format) => {
        if (!cancelled) setSuggested(format);
      },
      // Converting will say what is wrong with the PDF.
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [isImages, currentBytes]);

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
        name: target.label,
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
        bytes = await runPdfOperation(
          "applyAnnotations",
          bytes,
          activeDocument.annotations,
          await loadAnnotationFonts(activeDocument.annotations),
        );
      }
      if (somePages) bytes = await runPdfOperation("selectPages", bytes, selection);
      const format =
        target.id !== "images"
          ? target.id
          : imageFormat === "auto"
            ? (suggested ?? (await suggestImageFormat(bytes)))
            : imageFormat;
      const outputs = await convertFromPdf(
        bytes,
        current.name,
        format,
        { dpi, wordLayout: layout, basic, squeeze },
        task.setStatus,
      );
      if (format === "pdf") {
        const [output] = outputs;
        if (output.bytes === bytes) {
          return "This PDF cannot be made smaller: its pictures are small already.";
        }
        const saved = await saveOutputs(outputs);
        return saved && `${saved}: ${sizeText(bytes.length)} → ${sizeText(output.bytes.length)}`;
      }
      return saveOutputs(outputs);
    });

  const needsOffice = OFFICE_FORMATS.has(target.id) && !officeReady;
  const basic = needsOffice && target.basic !== undefined;
  const locked = needsOffice && officeMissing && !target.basic;
  const isWord = target.id === "docx" || target.id === "odt";

  return (
    <div className="tool-body">
      {basic && target.basic && (
        <ConverterNote
          task={target.title}
        >{`Basic conversion. ${target.basic.description}`}</ConverterNote>
      )}
      {locked && (
        <ConverterNote task={target.title}>
          {`${target.title} needs LibreOffice, which is not installed.`}
        </ConverterNote>
      )}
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

      {current && !locked && (
        <div className="tool-options">
          <div className="tool-option">
            <span>Pages</span>
            <div className="pages-choice">
              <div className="segmented" role="radiogroup" aria-label="Pages">
                <button
                  role="radio"
                  aria-checked={!somePages}
                  disabled={task.busy}
                  onClick={() => setSomePages(false)}
                >
                  All
                </button>
                <button
                  role="radio"
                  aria-checked={somePages}
                  disabled={task.busy}
                  onClick={() => setSomePages(true)}
                >
                  Custom
                </button>
              </div>
              {somePages && (
                <input
                  className="pages-input"
                  type="text"
                  aria-label="Page numbers"
                  placeholder="For example 1-5, 8"
                  autoFocus
                  value={selection}
                  disabled={task.busy}
                  onChange={(event) => setSelection(event.target.value)}
                />
              )}
            </div>
          </div>
          {isImages && (
            <label>
              Format
              <select
                value={imageFormat}
                disabled={task.busy}
                onChange={(event) => setImageFormat(event.target.value as PageImageFormat | "auto")}
              >
                <option value="auto">
                  {suggested ? `Automatic (${IMAGE_FORMATS[suggested].label})` : "Automatic"}
                </option>
                {PAGE_IMAGE_FORMATS.filter((id) => id !== "webp" || webp).map((id) => (
                  <option key={id} value={id}>
                    {IMAGE_FORMATS[id].label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {isWord && !basic && (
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
          {target.id === "pdf" && (
            <div className="segmented" role="radiogroup" aria-label="How much smaller">
              {(Object.keys(SQUEEZES) as Squeeze[]).map((id) => (
                <button
                  key={id}
                  role="radio"
                  aria-checked={squeeze === id}
                  onClick={() => setSqueeze(id)}
                >
                  {SQUEEZES[id].label}
                </button>
              ))}
            </div>
          )}
          {target.id === "pdf" && <p className="tool-hint">{SQUEEZES[squeeze].hint}</p>}
          {isImages && (
            <p className="tool-hint">
              {imageFormat === "auto"
                ? "Picks JPG for photos and scans, and PNG for text and drawings."
                : IMAGE_FORMATS[imageFormat].hint}
            </p>
          )}
          {isWord && !basic && (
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
          disabled={task.busy || !current || locked || (somePages && !selection.trim())}
          onClick={() => void convert()}
        >
          {task.busy ? "Converting…" : target.id === "pdf" ? "Make smaller" : "Convert"}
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
