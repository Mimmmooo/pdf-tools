import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { fixExactLayoutXml, fixPdfImport, fixSymbolText } from "../src/lib/convert/docxExact";

const textBox = (text: string) =>
  `<mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor relativeHeight="5" behindDoc="1" locked="0"><wps:cNvSpPr txBox="1"/><w:t>${text}</w:t></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape fillcolor="white" style="position:absolute"/></w:pict></mc:Fallback></mc:AlternateContent>`;
const shape = (color: string) =>
  `<w:pict><v:shape id="shape_0" fillcolor="${color}" stroked="f" style="position:absolute;margin-left:0pt"/></w:pict>`;
const picture = `<wp:anchor relativeHeight="7" behindDoc="1"><pic:pic/></wp:anchor>`;

describe("exact layout Word files", () => {
  const xml = fixExactLayoutXml(
    `<w:document><w:body><w:p>${shape("white")}${textBox("Hello")}${shape("red")}${picture}</w:p><w:sectPr><w:pgMar w:left="567" w:right="567" w:gutter="0" w:header="0" w:top="567" w:footer="0" w:bottom="567"/></w:sectPr></w:body></w:document>`,
  );

  it("puts text boxes in front", () => {
    expect(xml).toContain('<wp:anchor relativeHeight="5" behindDoc="0"');
    // Pictures keep their place.
    expect(xml).toContain('<wp:anchor relativeHeight="7" behindDoc="1">');
  });

  it("puts coloured shapes behind the text, in their order", () => {
    expect(xml).toContain('fillcolor="white" stroked="f" style="z-index:-999999;position:absolute');
    expect(xml).toContain('fillcolor="red" stroked="f" style="z-index:-999998;position:absolute');
    // The fallback copy of a text box is not a coloured shape.
    expect(xml).toContain(
      '<v:shape fillcolor="white" style="position:absolute"/></w:pict></mc:Fallback>',
    );
  });

  it("measures from the corner of the page", () => {
    expect(xml).toContain(
      '<w:pgMar w:left="0" w:right="0" w:gutter="0" w:header="0" w:top="0" w:footer="0" w:bottom="0"/>',
    );
  });

  it("does nothing twice", () => {
    expect(fixExactLayoutXml(xml)).toBe(xml);
  });
});

describe("symbol bullets from PDFs", () => {
  it("turns Symbol and Wingdings letters into real characters", () => {
    expect(fixSymbolText("<a:t>\uf0b7</a:t><w:t>\uf0fc done \uf0a7</w:t>")).toBe(
      "<a:t>\u2022</a:t><w:t>\u2713 done \u25aa</w:t>",
    );
  });

  it("fixes every slide of a presentation and keeps other files", async () => {
    const zip = new JSZip();
    zip.file("ppt/slides/slide1.xml", "<a:t>\uf0b7</a:t>");
    zip.file("ppt/slides/slide12.xml", "<a:t>\uf0d8</a:t>");
    zip.file("ppt/presentation.xml", "<p:presentation/>");
    const fixed = await JSZip.loadAsync(
      await fixPdfImport(await zip.generateAsync({ type: "uint8array" })),
    );
    expect(await fixed.file("ppt/slides/slide1.xml")!.async("string")).toBe("<a:t>\u2022</a:t>");
    expect(await fixed.file("ppt/slides/slide12.xml")!.async("string")).toBe("<a:t>\u27a2</a:t>");
    expect(await fixed.file("ppt/presentation.xml")!.async("string")).toBe("<p:presentation/>");
  });

  it("leaves files that are not documents alone", async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    expect(await fixPdfImport(bytes)).toBe(bytes);
  });
});
