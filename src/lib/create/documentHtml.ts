import { PAGE_SIZES } from "../convert/imagesToPdf";
import type { PageSizeName } from "../convert/imagesToPdf";

export type MarginName = "narrow" | "normal" | "wide";
export type FontChoice = "serif" | "sans" | "mono";

/** Page margins in points. */
export const MARGINS: Record<MarginName, number> = { narrow: 36, normal: 72, wide: 108 };

export interface DocumentSetup {
  pageSize: PageSizeName;
  orientation: "portrait" | "landscape";
  margin: MarginName;
  font: FontChoice;
}

/** Fonts that the bundled LibreOffice always has, with system fallbacks for other scripts. */
const FONTS: Record<FontChoice, string> = {
  serif: "'Liberation Serif', 'Times New Roman', serif",
  sans: "'Liberation Sans', Arial, sans-serif",
  mono: "'Liberation Mono', 'Courier New', monospace",
};

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (character) =>
    character === "&"
      ? "&amp;"
      : character === "<"
        ? "&lt;"
        : character === ">"
          ? "&gt;"
          : "&quot;",
  );

/**
 * Remove anything from the editor's HTML that should not reach the document: scripts, event
 * handlers, links to other sites. Pictures stay (they are data: URLs).
 */
export function cleanEditorHtml(html: string): string {
  return (
    html
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
      .replace(/\scontenteditable\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
      .replace(/\s(href|src)\s*=\s*("|')\s*javascript:[^"']*\2/gi, "")
      .replace(
        /<div class="doc-page-break"[^>]*><\/div>/gi,
        '<p style="page-break-before:always;margin:0"></p>',
      )
      // LibreOffice takes table borders from the table itself, not from the stylesheet.
      .replace(/<table\b/gi, '<table border="1" cellspacing="0" cellpadding="5" width="100%"')
      .replace(
        /<(td|th)\b/gi,
        '<$1 style="border:0.5pt solid #000000;padding:3pt 5pt;vertical-align:top"',
      )
  );
}

/** The whole document as HTML for LibreOffice's Writer, ready to become a PDF. */
export function buildDocumentHtml(body: string, setup: DocumentSetup, title: string): string {
  const size = PAGE_SIZES[setup.pageSize];
  const [width, height] =
    setup.orientation === "portrait" ? [size.width, size.height] : [size.height, size.width];
  const margin = MARGINS[setup.margin];
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>
@page { size: ${width}pt ${height}pt; margin: ${margin}pt; }
body { font-family: ${FONTS[setup.font]}; font-size: 12pt; line-height: 1.4; color: #000000; }
h1 { font-size: 24pt; margin: 0 0 10pt; }
h2 { font-size: 17pt; margin: 14pt 0 6pt; }
h3 { font-size: 13.5pt; margin: 12pt 0 4pt; }
p { margin: 0 0 8pt; }
blockquote { margin: 8pt 0 8pt 18pt; font-style: italic; color: #444444; }
table { border-collapse: collapse; width: 100%; margin: 6pt 0 10pt; }
td, th { border: 0.5pt solid #000000; padding: 3pt 5pt; vertical-align: top; }
img { max-width: 100%; }
</style>
</head>
<body>
${cleanEditorHtml(body)}
</body>
</html>
`;
}
