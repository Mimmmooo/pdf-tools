import { useEffect, useRef, useState } from "react";
import { loadPdf, PasswordRequiredError } from "../lib/pdfjs";
import type { LoadedPdf, PDFDocumentProxy } from "../lib/pdfjs";

export type PdfLoadState =
  | { status: "loading" }
  | { status: "ready"; pdf: PDFDocumentProxy; reloading: boolean }
  | { status: "password"; incorrect: boolean }
  | { status: "error"; message: string };

/**
 * Load `bytes` with pdf.js. When the bytes change after an edit, the previous
 * document stays on screen until the new one is ready, then it is released.
 */
export function usePdfDocument(bytes: Uint8Array, password: string | undefined): PdfLoadState {
  const [state, setState] = useState<PdfLoadState>({ status: "loading" });
  const current = useRef<LoadedPdf | null>(null);

  useEffect(() => {
    let cancelled = false;
    setState((previous) =>
      previous.status === "ready" ? { ...previous, reloading: true } : { status: "loading" },
    );

    loadPdf(bytes, password)
      .then((loaded) => {
        if (cancelled) {
          void loaded.destroy();
          return;
        }
        const previous = current.current;
        current.current = loaded;
        setState({ status: "ready", pdf: loaded.pdf, reloading: false });
        // Let React switch to the new document before the old one goes away.
        if (previous) setTimeout(() => void previous.destroy(), 0);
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
    };
  }, [bytes, password]);

  // Release the document when the viewer closes.
  useEffect(
    () => () => {
      void current.current?.destroy();
      current.current = null;
    },
    [],
  );

  return state;
}
