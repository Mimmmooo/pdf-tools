import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Combine,
  FilePlus2,
  FileText,
  Hash,
  PenLine,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { documentToPdf, imageFilesToPdf } from "../../lib/convert/convert";
import {
  baseName,
  extensionOf,
  IMAGE_EXTENSIONS,
  inputKind,
  OFFICE_EXTENSIONS,
} from "../../lib/convert/formats";
import { DEFAULT_IMAGE_OPTIONS, PAGE_SIZES } from "../../lib/convert/imagesToPdf";
import type { PageSizeName } from "../../lib/convert/imagesToPdf";
import { setDropHandler } from "../../lib/dropTarget";
import { runPdfOperation } from "../../lib/pdfOperationsClient";
import {
  isDesktop,
  officeConvert,
  pickFilePaths,
  pickPdfPaths,
  readAnyBrowserFile,
  readDocumentPath,
  readPdfPath,
} from "../../lib/platform";
import type { OpenedFile } from "../../lib/platform";
import { useDocumentStore } from "../../store/documentStore";
import type { PdfDocumentEntry } from "../../store/documentStore";
import { DropArea, StatusLine } from "../convert/shared";
import ConverterNote from "../convert/ConverterNote";
import { message, useTask } from "../convert/useTask";
import { selectConverterReady, useConverterStore } from "../../store/converterStore";
import { DEFAULT_STAMP } from "../../lib/pdf/pdfCreate";
import { darkPageEdges } from "../../lib/pdf/pageShades";
import { parsePageRanges } from "../../lib/pdf/pdfPageRanges";
import type { StampOptions, StampPosition } from "../../lib/pdf/pdfCreate";
import ColorInput from "../ColorInput";
import DocumentEditor from "./DocumentEditor";
import { loadAnnotationFonts, loadTextFonts } from "../../lib/systemFonts";

type CreateToolId = "blank" | "combine" | "write" | "stamp";

const TOOLS: Array<{ id: CreateToolId; title: string; description: string; icon: LucideIcon }> = [
  {
    id: "blank",
    title: "Blank PDF",
    description: "Empty pages in the size you need, ready to fill in or sign.",
    icon: FilePlus2,
  },
  {
    id: "write",
    title: "Write a document",
    description: "Type with headings, lists, tables and pictures, then save it as a PDF.",
    icon: PenLine,
  },
  {
    id: "combine",
    title: "Combine files",
    description: "PDFs, pictures and Office files joined into one PDF, in your order.",
    icon: Combine,
  },
  {
    id: "stamp",
    title: "Page numbers and watermark",
    description: "Add page numbers, a header, a footer or a watermark to a PDF.",
    icon: Hash,
  },
];

interface CreatePageProps {
  activeDocument: PdfDocumentEntry | null;
  onOpenPdfs: (files: OpenedFile[]) => void;
  /** Show the open document again (after changing it). */
  onShowDocument: () => void;
  onBack: () => void;
}

/** The Create screen: new PDFs from nothing, from files, from writing, or stamped pages. */
export default function CreatePage({
  activeDocument,
  onOpenPdfs,
  onShowDocument,
  onBack,
}: CreatePageProps) {
  const [toolId, setToolId] = useState<CreateToolId | null>(null);
  const officeReady = useConverterStore(selectConverterReady);
  const tool = TOOLS.find((item) => item.id === toolId);

  if (tool) {
    return (
      <section className={`convert-page${tool.id === "write" ? " is-wide" : ""}`} key={tool.id}>
        <div className="tool-workspace">
          <div className="convert-heading">
            <button
              className="back-button icon-only"
              aria-label="Back to Create"
              onClick={() => setToolId(null)}
            >
              <ArrowLeft size={18} />
            </button>
            <h1>{tool.title}</h1>
            <p>{tool.description}</p>
          </div>
          {tool.id === "blank" && <BlankWorkspace onOpenPdfs={onOpenPdfs} />}
          {tool.id === "combine" && (
            <CombineWorkspace officeReady={officeReady} onOpenPdfs={onOpenPdfs} />
          )}
          {tool.id === "write" && (
            <WriteWorkspace officeReady={officeReady} onOpenPdfs={onOpenPdfs} />
          )}
          {tool.id === "stamp" && (
            <StampWorkspace
              activeDocument={activeDocument}
              onOpenPdfs={onOpenPdfs}
              onShowDocument={onShowDocument}
            />
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="convert-page">
      <div className="convert-heading">
        <button className="back-button icon-only" aria-label="Back" onClick={onBack}>
          <ArrowLeft size={18} />
        </button>
        <h1>Create</h1>
        <p>Start a new PDF, write one, join files together, or finish one with page numbers.</p>
      </div>
      <div className="tool-grid is-create">
        {TOOLS.map((item) => (
          <button key={item.id} className="tool-tile" onClick={() => setToolId(item.id)}>
            <span className="tool-icon" aria-hidden="true">
              <item.icon size={20} />
            </span>
            <strong>{item.title}</strong>
            <span className="tool-description">{item.description}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function BlankWorkspace({ onOpenPdfs }: { onOpenPdfs: (files: OpenedFile[]) => void }) {
  const task = useTask();
  const [pageSize, setPageSize] = useState<PageSizeName>("a4");
  const [orientation, setOrientation] = useState<"portrait" | "landscape">("portrait");
  const [count, setCount] = useState(1);
  const size = PAGE_SIZES[pageSize];
  const ratio = orientation === "portrait" ? size.width / size.height : size.height / size.width;

  const create = () =>
    task.run(async () => {
      const bytes = await runPdfOperation("createBlankPdf", {
        pageSize,
        orientation,
        pageCount: count,
      });
      onOpenPdfs([{ name: "Untitled.pdf", path: null, bytes }]);
      return "";
    });

  return (
    <div className="tool-body">
      <div className="blank-preview" aria-hidden="true">
        {Array.from({ length: Math.min(count, 4) }, (_, index) => (
          <span
            key={index}
            className="blank-sheet"
            style={{ aspectRatio: String(ratio), zIndex: 4 - index }}
          />
        ))}
      </div>
      <div className="tool-options">
        <label>
          Page size
          <select
            value={pageSize}
            onChange={(event) => setPageSize(event.target.value as PageSizeName)}
          >
            {Object.entries(PAGE_SIZES).map(([id, item]) => (
              <option key={id} value={id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <div className="segmented" role="radiogroup" aria-label="Orientation">
          {(["portrait", "landscape"] as const).map((value) => (
            <button
              key={value}
              role="radio"
              aria-checked={orientation === value}
              onClick={() => setOrientation(value)}
            >
              {value === "portrait" ? "Portrait" : "Landscape"}
            </button>
          ))}
        </div>
        <label>
          Pages
          <input
            className="number-input"
            type="number"
            min={1}
            max={500}
            value={count}
            onChange={(event) =>
              setCount(Math.max(1, Math.min(500, Math.round(Number(event.target.value) || 1))))
            }
          />
        </label>
      </div>
      <StatusLine busy={task.busy} status={task.status} error={task.error} />
      <div className="tool-actions">
        <button className="primary-button" disabled={task.busy} onClick={() => void create()}>
          {task.busy ? "Creating…" : "Create PDF"}
        </button>
      </div>
    </div>
  );
}

interface QueuedFile {
  id: number;
  name: string;
  bytes: Uint8Array;
}

let nextFileId = 1;
const COMBINE_EXTENSIONS = ["pdf", ...IMAGE_EXTENSIONS, ...OFFICE_EXTENSIONS];

function CombineWorkspace({
  officeReady,
  onOpenPdfs,
}: {
  officeReady: boolean;
  onOpenPdfs: (files: OpenedFile[]) => void;
}) {
  const task = useTask();
  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  const accept = (files: OpenedFile[]) => {
    const fitting = files.filter((file) => COMBINE_EXTENSIONS.includes(extensionOf(file.name)));
    task.setError(
      fitting.length < files.length ? "Some files are not PDFs, pictures or documents." : "",
    );
    setQueue((list) => [
      ...list,
      ...fitting.map((file) => ({ id: nextFileId++, name: file.name, bytes: file.bytes })),
    ]);
  };

  const readPath = (path: string) =>
    extensionOf(path) === "pdf" ? readPdfPath(path) : readDocumentPath(path);

  useEffect(() => {
    setDropHandler((paths) => {
      void Promise.all(
        paths.filter((path) => COMBINE_EXTENSIONS.includes(extensionOf(path))).map(readPath),
      ).then(accept, (failure: unknown) => task.setError(message(failure)));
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
      const paths = await pickFilePaths([
        { name: "PDFs, pictures and documents", extensions: COMBINE_EXTENSIONS },
      ]);
      accept(await Promise.all(paths.map(readPath)));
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

  const needsOffice = queue.some((file) => inputKind(file.name) === "office");

  const combine = () =>
    task.run(async () => {
      const parts: Uint8Array[] = [];
      for (const [index, file] of queue.entries()) {
        task.setStatus(`Preparing ${file.name} (${index + 1} of ${queue.length})…`);
        const kind = inputKind(file.name);
        if (kind === "pdf") parts.push(file.bytes);
        else if (kind === "image") {
          parts.push((await imageFilesToPdf([file], DEFAULT_IMAGE_OPTIONS, "part.pdf")).bytes);
        } else parts.push((await documentToPdf(file.bytes, file.name)).bytes);
      }
      task.setStatus("Joining…");
      const [first, ...rest] = parts;
      const bytes = rest.length ? await runPdfOperation("appendPdfs", first, rest) : first;
      const name = queue.length === 1 ? `${baseName(queue[0].name)}.pdf` : "Combined.pdf";
      onOpenPdfs([{ name, path: null, bytes }]);
      setQueue([]);
      return "";
    });

  return (
    <div className="tool-body">
      {queue.length === 0 ? (
        <DropArea
          title="Drop files here"
          hint=".pdf  .jpg  .png  .docx  .pptx  .xlsx  …"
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
      {needsOffice && (
        <ConverterNote task="Combining Office files">
          Word, PowerPoint and Excel files need LibreOffice.
        </ConverterNote>
      )}
      <StatusLine busy={task.busy} status={task.status} error={task.error} />
      <div className="tool-actions">
        <button
          className="primary-button"
          disabled={task.busy || queue.length === 0 || (needsOffice && !officeReady)}
          onClick={() => void combine()}
        >
          {task.busy
            ? "Combining…"
            : queue.length > 1
              ? `Combine ${queue.length} files`
              : "Create PDF"}
        </button>
      </div>
      <input
        ref={inputRef}
        className="file-input"
        type="file"
        multiple
        accept={COMBINE_EXTENSIONS.map((extension) => `.${extension}`).join(",")}
        aria-label="Choose files to combine"
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          void Promise.all(files.map(readAnyBrowserFile)).then(accept);
        }}
      />
    </div>
  );
}

function WriteWorkspace({
  officeReady,
  onOpenPdfs,
}: {
  officeReady: boolean;
  onOpenPdfs: (files: OpenedFile[]) => void;
}) {
  const task = useTask();
  const create = (html: string, title: string) =>
    task.run(async () => {
      const name = `${title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "Document"}.pdf`;
      const bytes = await officeConvert(new TextEncoder().encode(html), "document.html", "pdf");
      onOpenPdfs([{ name, path: null, bytes }]);
      return "";
    });
  return (
    <div className="tool-body">
      <ConverterNote task="Saving a written document">
        Saving as a PDF needs LibreOffice. You can write already; your draft is kept.
      </ConverterNote>
      <StatusLine busy={task.busy} status={task.status} error={task.error} />
      <DocumentEditor
        busy={task.busy}
        canExport={officeReady}
        onExport={(html, title) => void create(html, title)}
      />
    </div>
  );
}

const POSITIONS: Array<{ id: StampPosition; label: string }> = [
  { id: "bottom-center", label: "Bottom centre" },
  { id: "bottom-right", label: "Bottom right" },
  { id: "bottom-left", label: "Bottom left" },
  { id: "top-center", label: "Top centre" },
  { id: "top-right", label: "Top right" },
  { id: "top-left", label: "Top left" },
];

const FORMATS = ["{n}", "Page {n}", "Page {n} of {total}", "{n} / {total}", "- {n} -"];

function StampWorkspace({
  activeDocument,
  onOpenPdfs,
  onShowDocument,
}: {
  activeDocument: PdfDocumentEntry | null;
  onOpenPdfs: (files: OpenedFile[]) => void;
  onShowDocument: () => void;
}) {
  const task = useTask();
  const applyEdit = useDocumentStore((state) => state.applyEdit);
  const [source, setSource] = useState<OpenedFile | null>(null);
  const [numbers, setNumbers] = useState(true);
  const [position, setPosition] = useState<StampPosition>("bottom-center");
  const [format, setFormat] = useState("Page {n} of {total}");
  const [start, setStart] = useState(1);
  const [header, setHeader] = useState("");
  const [footer, setFooter] = useState("");
  const [watermark, setWatermark] = useState("");
  const [markColor, setMarkColor] = useState("#e5484d");
  const [markOpacity, setMarkOpacity] = useState(0.2);
  const [diagonal, setDiagonal] = useState(true);
  const [pages, setPages] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const usingOpen = !source && activeDocument !== null;
  const current =
    source ?? (activeDocument ? { name: activeDocument.name, bytes: activeDocument.bytes } : null);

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

  const options: StampOptions = {
    ...DEFAULT_STAMP,
    pages,
    pageNumbers: numbers ? { position, format, start } : undefined,
    // Header and footer stay clear of the page numbers.
    header: header.trim()
      ? { text: header, align: numbers && position === "top-center" ? "left" : "center" }
      : undefined,
    footer: footer.trim()
      ? {
          text: footer,
          align:
            numbers && position.startsWith("bottom")
              ? position === "bottom-left"
                ? "right"
                : "left"
              : "center",
        }
      : undefined,
    watermark: watermark.trim()
      ? {
          text: watermark,
          opacity: markOpacity,
          color: markColor,
          size: diagonal ? 96 : 72,
          angle: diagonal ? 45 : 0,
        }
      : undefined,
  };
  const nothing = !numbers && !header.trim() && !footer.trim() && !watermark.trim();

  /** The options, with the pages whose edges are dark (where dark text would not show). */
  const withShades = async (bytes: Uint8Array): Promise<StampOptions> => {
    if (!numbers && !header.trim() && !footer.trim()) return options;
    try {
      const chosen = (count: number) =>
        pages.trim()
          ? parsePageRanges(pages, count)
          : Array.from({ length: count }, (_, index) => index + 1);
      return { ...options, darkEdges: await darkPageEdges(bytes, chosen, options.margin + 16) };
    } catch {
      // The plain colour is still right on ordinary white pages.
      return options;
    }
  };

  /** Fonts for Bangla and other letters Helvetica lacks in the stamped text. */
  const stampFonts = () =>
    loadTextFonts([
      { text: `${header} ${footer} ${numbers ? format : ""}`, format: { font: "sans" } },
      { text: watermark, format: { font: "sans", bold: true } },
    ]);

  const apply = () =>
    task.run(async () => {
      if (!current) throw new Error("Choose a PDF first.");
      if (usingOpen && activeDocument) {
        const base =
          activeDocument.annotations.length > 0
            ? await runPdfOperation(
                "applyAnnotations",
                activeDocument.bytes,
                activeDocument.annotations,
                await loadAnnotationFonts(activeDocument.annotations),
              )
            : activeDocument.bytes;
        applyEdit(
          activeDocument.id,
          await runPdfOperation("stampPages", base, await withShades(base), await stampFonts()),
          "Page numbers, header, footer or watermark added",
        );
        onShowDocument();
        return "";
      }
      const bytes = await runPdfOperation(
        "stampPages",
        current.bytes,
        await withShades(current.bytes),
        await stampFonts(),
      );
      onOpenPdfs([{ name: `${baseName(current.name)} (numbered).pdf`, path: null, bytes }]);
      return "";
    });

  return (
    <div className="tool-body">
      {current ? (
        <div className="tool-source">
          <span className="tool-source-icon">
            <FileText size={20} />
          </span>
          <span className="tool-source-name">
            <strong title={current.name}>{current.name}</strong>
            <span>
              {usingOpen ? "The PDF you have open (you can undo the change)" : "Opens as a new PDF"}
            </span>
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

      <fieldset className="stamp-section">
        <label className="tool-check">
          <input
            type="checkbox"
            checked={numbers}
            onChange={(event) => setNumbers(event.target.checked)}
          />
          Page numbers
        </label>
        {numbers && (
          <div className="tool-options">
            <label>
              Position
              <select
                value={position}
                onChange={(event) => setPosition(event.target.value as StampPosition)}
              >
                {POSITIONS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Style
              <select value={format} onChange={(event) => setFormat(event.target.value)}>
                {FORMATS.map((item) => (
                  <option key={item} value={item}>
                    {item.replace("{n}", "3").replace("{total}", "12")}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Start at
              <input
                className="number-input"
                type="number"
                min={0}
                value={start}
                onChange={(event) =>
                  setStart(Math.max(0, Math.round(Number(event.target.value) || 0)))
                }
              />
            </label>
          </div>
        )}
      </fieldset>

      <fieldset className="stamp-section">
        <div className="tool-options">
          <label className="grow">
            Header
            <input
              className="text-input"
              value={header}
              placeholder="Text at the top of each page"
              onChange={(event) => setHeader(event.target.value)}
            />
          </label>
          <label className="grow">
            Footer
            <input
              className="text-input"
              value={footer}
              placeholder="Text at the bottom; {date} adds today's date"
              onChange={(event) => setFooter(event.target.value)}
            />
          </label>
        </div>
      </fieldset>

      <fieldset className="stamp-section">
        <div className="tool-options">
          <label className="grow">
            Watermark
            <input
              className="text-input"
              value={watermark}
              placeholder="For example CONFIDENTIAL or DRAFT"
              onChange={(event) => setWatermark(event.target.value)}
            />
          </label>
          {watermark.trim() && (
            <>
              <label>
                Colour
                <ColorInput
                  live
                  value={markColor}
                  label="Watermark colour"
                  onChange={setMarkColor}
                />
              </label>
              <label>
                Strength
                <input
                  type="range"
                  min={0.08}
                  max={0.6}
                  step={0.02}
                  value={markOpacity}
                  onChange={(event) => setMarkOpacity(Number(event.target.value))}
                />
              </label>
              <div className="segmented" role="radiogroup" aria-label="Direction">
                <button role="radio" aria-checked={diagonal} onClick={() => setDiagonal(true)}>
                  Diagonal
                </button>
                <button role="radio" aria-checked={!diagonal} onClick={() => setDiagonal(false)}>
                  Straight
                </button>
              </div>
            </>
          )}
        </div>
      </fieldset>

      <div className="tool-options">
        <label className="grow">
          Pages
          <input
            className="text-input"
            value={pages}
            placeholder="All pages, or for example 2-10, 12"
            onChange={(event) => setPages(event.target.value)}
          />
        </label>
      </div>
      <p className="tool-hint">
        Text uses a standard font that covers English and Western European letters.
      </p>

      <StatusLine busy={task.busy} status={task.status} error={task.error} />
      <div className="tool-actions">
        <button
          className="primary-button"
          disabled={task.busy || !current || nothing}
          onClick={() => void apply()}
        >
          {task.busy ? "Adding…" : "Add to PDF"}
        </button>
      </div>
      <input
        ref={inputRef}
        className="file-input"
        type="file"
        accept=".pdf,application/pdf"
        aria-label="Choose a PDF"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void readAnyBrowserFile(file).then(setSource);
        }}
      />
    </div>
  );
}
