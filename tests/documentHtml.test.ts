import { describe, expect, it } from "vitest";
import { buildDocumentHtml, cleanEditorHtml } from "../src/lib/create/documentHtml";

describe("document to PDF", () => {
  it("removes scripts, handlers and javascript links but keeps content", () => {
    const html = cleanEditorHtml(
      '<p onclick="steal()">Hi<script>alert(1)</script></p><a href="javascript:evil()">x</a><img src="data:image/png;base64,AA" onerror="x()">',
    );
    expect(html).toBe('<p>Hi</p><a>x</a><img src="data:image/png;base64,AA">');
  });

  it("turns page breaks into real ones", () => {
    expect(cleanEditorHtml('<div class="doc-page-break" contenteditable="false"></div>')).toBe(
      '<p style="page-break-before:always;margin:0"></p>',
    );
  });

  it("gives tables borders LibreOffice understands", () => {
    expect(
      cleanEditorHtml('<table class="doc-table"><tbody><tr><td>A</td></tr></tbody></table>'),
    ).toBe(
      '<table border="1" cellspacing="0" cellpadding="5" width="100%" class="doc-table"><tbody><tr><td style="border:0.5pt solid #000000;padding:3pt 5pt;vertical-align:top">A</td></tr></tbody></table>',
    );
  });

  it("sets the page size, orientation, margins and font", () => {
    const html = buildDocumentHtml(
      "<h1>Hello</h1>",
      { pageSize: "letter", orientation: "landscape", margin: "narrow", font: "sans" },
      "Hello <world>",
    );
    expect(html).toContain("@page { size: 792pt 612pt; margin: 36pt; }");
    expect(html).toContain("Liberation Sans");
    expect(html).toContain("<title>Hello &lt;world&gt;</title>");
    expect(html).toContain("<h1>Hello</h1>");
  });
});
