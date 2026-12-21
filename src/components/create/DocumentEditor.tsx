import { useEffect, useRef, useState } from "react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  ImagePlus,
  Italic,
  List,
  ListOrdered,
  Minus,
  Redo2,
  Scissors,
  Strikethrough,
  Table,
  Underline,
  Undo2,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { PAGE_SIZES } from "../../lib/convert/imagesToPdf";
import type { PageSizeName } from "../../lib/convert/imagesToPdf";
import { buildDocumentHtml, MARGINS } from "../../lib/create/documentHtml";
import type { DocumentSetup, FontChoice, MarginName } from "../../lib/create/documentHtml";
import { PICTURE_FILES } from "../../lib/convert/formats";
import { readPicture } from "../../lib/insertPicture";
import { logError } from "../../lib/log";
import { useDocumentStore } from "../../store/documentStore";
import ColorInput from "../ColorInput";

const DRAFT_KEY = "pdf-studio.document-draft";

/** An empty title and paragraph; their hints are placeholders, not text of the document. */
const STARTER = "<h1><br></h1><p><br></p>";

/** The text earlier versions started a new document with. */
const OLD_STARTER = `<h1>Untitled document</h1><p>Start writing here. Use the toolbar for headings, lists, tables and pictures.</p>`;

function loadDraft(): string {
  try {
    const draft = localStorage.getItem(DRAFT_KEY);
    return draft && draft !== OLD_STARTER ? draft : STARTER;
  } catch {
    return STARTER;
  }
}

/** Show the placeholders while the document has nothing in it. */
function markBlank(paper: HTMLElement) {
  const blank = !paper.textContent?.trim() && !paper.querySelector("img, table, hr");
  paper.classList.toggle("is-blank", blank);
}

function saveDraft(html: string) {
  try {
    localStorage.setItem(DRAFT_KEY, html);
  } catch {
    // Storage can be unavailable; the draft then lives only on screen.
  }
}

const run = (command: string, value?: string) => {
  document.execCommand(command, false, value);
};

interface DocumentEditorProps {
  busy: boolean;
  canExport: boolean;
  onExport: (html: string, title: string) => void;
}

/** A simple word processor: what you write here becomes a PDF with real, selectable text. */
export default function DocumentEditor({ busy, canExport, onExport }: DocumentEditorProps) {
  const paperRef = useRef<HTMLDivElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const [setup, setSetup] = useState<DocumentSetup>({
    pageSize: "a4",
    orientation: "portrait",
    margin: "normal",
    font: "serif",
  });
  const [block, setBlock] = useState("p");
  const [color, setColor] = useState("#171933");

  useEffect(() => {
    const paper = paperRef.current;
    if (paper && !paper.innerHTML) paper.innerHTML = loadDraft();
    if (paper) markBlank(paper);
    document.execCommand("styleWithCSS", false, "false");
    // New lines become paragraphs, so lists and headings convert cleanly.
    document.execCommand("defaultParagraphSeparator", false, "p");
  }, []);

  // Keep the block-style menu in step with where the caret is.
  useEffect(() => {
    const onSelection = () => {
      const paper = paperRef.current;
      const node = window.getSelection()?.anchorNode;
      if (!paper || !node || !paper.contains(node)) return;
      let element: HTMLElement | null = node instanceof HTMLElement ? node : node.parentElement;
      while (
        element &&
        element !== paper &&
        !/^(H1|H2|H3|P|BLOCKQUOTE|LI)$/.test(element.tagName)
      ) {
        element = element.parentElement;
      }
      const tag = element && element !== paper ? element.tagName.toLowerCase() : "p";
      setBlock(tag === "li" ? "p" : tag);
    };
    document.addEventListener("selectionchange", onSelection);
    return () => document.removeEventListener("selectionchange", onSelection);
  }, []);

  /** Run an editing command where the caret is, keeping the caret there. */
  const command = (name: string, value?: string) => {
    const paper = paperRef.current;
    if (!paper) return;
    const selection = window.getSelection();
    const range =
      selection && selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : null;
    paper.focus();
    if (selection && range && paper.contains(range.startContainer)) {
      selection.removeAllRanges();
      selection.addRange(range);
    }
    run(name, value);
    // Some engines wrap a new list in the paragraph it came from; unwrap it and put the caret
    // back where it was (moving the list would otherwise lose it).
    let movedList: Element | null = null;
    for (const list of Array.from(paper.querySelectorAll("p > ul, p > ol"))) {
      const parent = list.parentElement;
      if (parent && parent.childNodes.length === 1) {
        parent.replaceWith(list);
        movedList = list;
      }
    }
    if (movedList && selection) {
      // Moving the list loses the caret: put it back at the end of the item that was edited.
      const caret = document.createRange();
      const text =
        range && range.startContainer.isConnected && movedList.contains(range.startContainer)
          ? range.startContainer
          : null;
      if (text) caret.setStart(text, Math.min(range!.startOffset, text.textContent?.length ?? 0));
      else caret.selectNodeContents(movedList.lastElementChild ?? movedList);
      caret.collapse(text !== null);
      selection.removeAllRanges();
      selection.addRange(caret);
    }
    markBlank(paper);
    saveDraft(paper.innerHTML);
  };

  const insertHtml = (html: string) => command("insertHTML", html);

  const insertTable = () => {
    const cell = "<td><br></td>";
    const row = `<tr>${cell.repeat(3)}</tr>`;
    insertHtml(`<table class="doc-table"><tbody>${row.repeat(3)}</tbody></table><p><br></p>`);
  };

  const addImage = async (file: File) => {
    try {
      const { src } = await readPicture(new Uint8Array(await file.arrayBuffer()));
      insertHtml(`<p><img src="${src}" alt=""></p>`);
    } catch (error) {
      logError("The picture could not be added:", error);
      useDocumentStore
        .getState()
        .setError(error instanceof Error ? error.message : "The picture could not be added.");
    }
  };

  const tools: Array<{ label: string; icon: LucideIcon; action: () => void } | "divider"> = [
    { label: "Bold", icon: Bold, action: () => command("bold") },
    { label: "Italic", icon: Italic, action: () => command("italic") },
    { label: "Underline", icon: Underline, action: () => command("underline") },
    { label: "Strikethrough", icon: Strikethrough, action: () => command("strikeThrough") },
    "divider",
    { label: "Align left", icon: AlignLeft, action: () => command("justifyLeft") },
    { label: "Centre", icon: AlignCenter, action: () => command("justifyCenter") },
    { label: "Align right", icon: AlignRight, action: () => command("justifyRight") },
    { label: "Justify", icon: AlignJustify, action: () => command("justifyFull") },
    "divider",
    { label: "Bulleted list", icon: List, action: () => command("insertUnorderedList") },
    { label: "Numbered list", icon: ListOrdered, action: () => command("insertOrderedList") },
    "divider",
    { label: "Table", icon: Table, action: insertTable },
    { label: "Picture", icon: ImagePlus, action: () => imageInput.current?.click() },
    { label: "Line", icon: Minus, action: () => command("insertHorizontalRule") },
    {
      label: "Page break",
      icon: Scissors,
      action: () =>
        insertHtml(`<div class="doc-page-break" contenteditable="false"></div><p><br></p>`),
    },
    "divider",
    { label: "Undo", icon: Undo2, action: () => command("undo") },
    { label: "Redo", icon: Redo2, action: () => command("redo") },
  ];

  const size = PAGE_SIZES[setup.pageSize];
  const width = setup.orientation === "portrait" ? size.width : size.height;
  const margin = MARGINS[setup.margin];

  const exportPdf = () => {
    const paper = paperRef.current;
    if (!paper) return;
    const title =
      paper.querySelector("h1, h2, h3, p")?.textContent?.trim().slice(0, 60) || "Document";
    onExport(buildDocumentHtml(paper.innerHTML, setup, title), title);
  };

  return (
    <div className="doc-editor">
      <div className="doc-toolbar" role="toolbar" aria-label="Formatting">
        <select
          aria-label="Text style"
          value={block}
          onChange={(event) => {
            setBlock(event.target.value);
            command("formatBlock", `<${event.target.value}>`);
          }}
        >
          <option value="p">Normal text</option>
          <option value="h1">Title</option>
          <option value="h2">Heading</option>
          <option value="h3">Subheading</option>
          <option value="blockquote">Quote</option>
        </select>
        <span className="doc-divider" />
        <ColorInput
          className="doc-color"
          value={color}
          label="Text colour"
          onChange={(next) => {
            setColor(next);
            command("foreColor", next);
          }}
        />
        <span className="doc-divider" />
        {tools.map((tool, index) =>
          tool === "divider" ? (
            <span key={`divider-${index}`} className="doc-divider" />
          ) : (
            <button
              key={tool.label}
              className="tool-button"
              aria-label={tool.label}
              title={tool.label}
              // Keep the text selection while clicking the toolbar.
              onMouseDown={(event) => event.preventDefault()}
              onClick={tool.action}
            >
              <tool.icon size={16} />
            </button>
          ),
        )}
      </div>

      <div className="doc-setup">
        <label>
          Page
          <select
            value={setup.pageSize}
            onChange={(event) =>
              setSetup((current) => ({ ...current, pageSize: event.target.value as PageSizeName }))
            }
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
              aria-checked={setup.orientation === value}
              onClick={() => setSetup((current) => ({ ...current, orientation: value }))}
            >
              {value === "portrait" ? "Portrait" : "Landscape"}
            </button>
          ))}
        </div>
        <label>
          Margins
          <select
            value={setup.margin}
            onChange={(event) =>
              setSetup((current) => ({ ...current, margin: event.target.value as MarginName }))
            }
          >
            <option value="narrow">Narrow</option>
            <option value="normal">Normal</option>
            <option value="wide">Wide</option>
          </select>
        </label>
        <label>
          Font
          <select
            value={setup.font}
            onChange={(event) =>
              setSetup((current) => ({ ...current, font: event.target.value as FontChoice }))
            }
          >
            <option value="serif">Serif</option>
            <option value="sans">Sans serif</option>
            <option value="mono">Monospace</option>
          </select>
        </label>
        <span className="doc-setup-spacer" />
        <button className="primary-button" disabled={busy || !canExport} onClick={exportPdf}>
          {busy ? "Creating…" : "Create PDF"}
        </button>
      </div>

      <div className="doc-desk">
        <div
          ref={paperRef}
          className={`doc-paper font-${setup.font}`}
          contentEditable
          suppressContentEditableWarning
          spellCheck
          aria-label="Document"
          style={{
            width: `${width * (96 / 72)}px`,
            padding: `${margin * (96 / 72)}px`,
          }}
          onFocus={(event) => {
            // A new document is typed from its title. After the click has placed the caret.
            const paper = event.currentTarget;
            window.setTimeout(() => {
              const title = paper.firstElementChild;
              if (!paper.classList.contains("is-blank") || !title) return;
              const caret = document.createRange();
              caret.setStart(title, 0);
              caret.collapse(true);
              window.getSelection()?.removeAllRanges();
              window.getSelection()?.addRange(caret);
            });
          }}
          onInput={(event) => {
            markBlank(event.currentTarget);
            saveDraft(event.currentTarget.innerHTML);
          }}
        />
      </div>

      <input
        ref={imageInput}
        className="file-input"
        type="file"
        accept={PICTURE_FILES}
        aria-label="Choose a picture"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void addImage(file);
        }}
      />
    </div>
  );
}
