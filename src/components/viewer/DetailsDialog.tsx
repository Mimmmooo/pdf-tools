import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { documentDetails } from "../../lib/documentDetails";
import { logError } from "../../lib/log";
import type { PDFDocumentProxy } from "../../lib/pdfjs";
import type { PdfDocumentEntry } from "../../store/documentStore";

/** What the file is: its size, pages, title, author and dates. */
export default function DetailsDialog({
  pdf,
  doc,
  onClose,
}: {
  pdf: PDFDocumentProxy;
  doc: PdfDocumentEntry;
  onClose: () => void;
}) {
  const [details, setDetails] = useState<Array<[string, string]>>([]);
  useEffect(() => {
    let cancelled = false;
    documentDetails(pdf, doc).then(
      (found) => !cancelled && setDetails(found),
      (error: unknown) => logError("The details could not be read:", error),
    );
    return () => {
      cancelled = true;
    };
  }, [pdf, doc]);

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="modal-backdrop">
          <Dialog.Content
            className="modal details-dialog"
            aria-describedby={undefined}
            onKeyDown={(event) => event.stopPropagation()}
          >
            <header className="settings-heading">
              <Dialog.Title>Document details</Dialog.Title>
              <Dialog.Close className="tool-button" aria-label="Close">
                <X size={17} />
              </Dialog.Close>
            </header>
            <dl className="details-list">
              {details.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
