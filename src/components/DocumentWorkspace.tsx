import { FileCheck2 } from "lucide-react";
import { formatFileSize } from "../pdfFiles";
import type { PdfDocumentEntry } from "../store/documentStore";

interface DocumentWorkspaceProps {
  document: PdfDocumentEntry;
}

/** Placeholder for the active document; the page viewer replaces it in Step 2. */
export default function DocumentWorkspace({ document }: DocumentWorkspaceProps) {
  return (
    <section className="workspace">
      <div className="selected-file">
        <FileCheck2 size={21} />
        <div className="selected-file-details">
          <strong>{document.name}</strong>
          <span>
            {formatFileSize(document.bytes.byteLength)}
            {document.path ? ` · ${document.path}` : ""}
          </span>
        </div>
      </div>
    </section>
  );
}
