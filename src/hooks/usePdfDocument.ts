import { useEffect, useState } from "react";
import { loadPdf, PasswordRequiredError } from "../lib/pdfjs";
import type { PDFDocumentProxy } from "../lib/pdfjs";

export type PdfLoadState =
  | { status: "loading" }
  | { status: "ready"; pdf: PDFDocumentProxy }
  | { status: "password"; incorrect: boolean }
  | { status: "error"; message: string };

/** Load `bytes` with pdf.js and release the document when it changes or unmounts. */
export function usePdfDocument(bytes: Uint8Array, password: string | undefined): PdfLoadState {
  const [state, setState] = useState<PdfLoadState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    let destroy: (() => Promise<void>) | undefined;
    setState({ status: "loading" });

    loadPdf(bytes, password)
      .then((loaded) => {
        if (cancelled) {
          void loaded.destroy();
          return;
        }
        destroy = loaded.destroy;
        setState({ status: "ready", pdf: loaded.pdf });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (error instanceof PasswordRequiredError) {
          setState({ status: "password", incorrect: error.incorrect });
        } else {
          const message = error instanceof Error ? error.message : "Unknown error.";
          setState({ status: "error", message: `This PDF could not be opened. ${message}` });
        }
      });

    return () => {
      cancelled = true;
      void destroy?.();
    };
  }, [bytes, password]);

  return state;
}
