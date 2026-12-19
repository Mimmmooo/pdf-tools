import { useEffect, useState } from "react";
import { resolveDestination } from "../../lib/outline";
import type { PdfTarget } from "../../lib/outline";
import { openWebLink, webAddress } from "../../lib/links";
import { logError } from "../../lib/log";
import type { PDFDocumentProxy, PDFPageProxy } from "../../lib/pdfjs";
import type { PageViewport } from "./PageView";

interface PageLink {
  rect: [number, number, number, number];
  /** A web page or e-mail address. */
  address: string | null;
  /** A place in this PDF. */
  destination: string | unknown[] | null;
}

async function readLinks(page: PDFPageProxy): Promise<PageLink[]> {
  const annotations = await page.getAnnotations();
  return annotations.flatMap((annotation): PageLink[] => {
    if (annotation.subtype !== "Link") return [];
    const address = annotation.url ? webAddress(annotation.url) : null;
    const destination = annotation.dest ?? null;
    return address || destination ? [{ rect: annotation.rect, address, destination }] : [];
  });
}

interface PageLinksProps {
  pdf: PDFDocumentProxy;
  page: PDFPageProxy;
  viewport: PageViewport;
  onGoTo: (target: PdfTarget) => void;
}

/** The links of a page: to other places in the PDF, and to web pages. */
export default function PageLinks({ pdf, page, viewport, onGoTo }: PageLinksProps) {
  const [links, setLinks] = useState<PageLink[]>([]);
  useEffect(() => {
    let cancelled = false;
    readLinks(page).then(
      (found) => !cancelled && setLinks(found),
      (error: unknown) => logError("The links of a page could not be read:", error),
    );
    return () => {
      cancelled = true;
    };
  }, [page]);

  const follow = async ({ address, destination }: PageLink) => {
    if (address) {
      openWebLink(address);
      return;
    }
    const target = await resolveDestination(pdf, destination);
    if (target) onGoTo(target);
  };

  return links.map((link, index) => {
    const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(link.rect);
    return (
      <button
        key={index}
        className="page-link"
        // Shows where a web link leads before it is clicked.
        aria-label={link.address ?? "Go to this place in the PDF"}
        style={{
          left: Math.min(x1, x2),
          top: Math.min(y1, y2),
          width: Math.abs(x2 - x1),
          height: Math.abs(y2 - y1),
        }}
        onClick={() => void follow(link)}
      />
    );
  });
}
