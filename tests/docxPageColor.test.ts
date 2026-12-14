import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import {
  addDisplayBackgroundShape,
  addPageBackground,
  setDocxPageColor,
} from "../src/lib/convert/docxPageColor";

const documentXml =
  '<?xml version="1.0"?><w:document xmlns:w="x"><w:body><w:p/></w:body></w:document>';

describe("addPageBackground", () => {
  it("puts the colour first in the document", () => {
    expect(addPageBackground(documentXml, "#f4d6d4")).toContain(
      '<w:document xmlns:w="x"><w:background w:color="F4D6D4"/><w:body>',
    );
  });

  it("replaces an existing background", () => {
    const once = addPageBackground(documentXml, "#000000");
    const twice = addPageBackground(once, "#ffffff");
    expect(twice.match(/<w:background/g)).toHaveLength(1);
    expect(twice).toContain('w:color="FFFFFF"');
  });
});

describe("addDisplayBackgroundShape", () => {
  it("goes after the zoom setting, as Word's schema orders it", () => {
    const settings =
      '<w:settings xmlns:w="x"><w:zoom w:percent="100"/><w:defaultTabStop w:val="709"/></w:settings>';
    expect(addDisplayBackgroundShape(settings)).toBe(
      '<w:settings xmlns:w="x"><w:zoom w:percent="100"/><w:displayBackgroundShape/><w:defaultTabStop w:val="709"/></w:settings>',
    );
  });

  it("goes first when there is nothing before it, and only once", () => {
    const settings = '<w:settings xmlns:w="x"><w:defaultTabStop w:val="709"/></w:settings>';
    const once = addDisplayBackgroundShape(settings);
    expect(once).toBe(
      '<w:settings xmlns:w="x"><w:displayBackgroundShape/><w:defaultTabStop w:val="709"/></w:settings>',
    );
    expect(addDisplayBackgroundShape(once)).toBe(once);
  });
});

describe("setDocxPageColor", () => {
  it("patches a .docx and leaves other files alone", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", documentXml);
    zip.file("word/settings.xml", '<w:settings xmlns:w="x"/>'.replace("/>", "></w:settings>"));
    zip.file("word/styles.xml", "<styles/>");
    const bytes = await zip.generateAsync({ type: "uint8array" });

    const patched = await JSZip.loadAsync(await setDocxPageColor(bytes, "#336699"));
    expect(await patched.file("word/document.xml")!.async("string")).toContain('w:color="336699"');
    expect(await patched.file("word/settings.xml")!.async("string")).toContain(
      "<w:displayBackgroundShape/>",
    );
    expect(await patched.file("word/styles.xml")!.async("string")).toBe("<styles/>");
  });

  it("returns non-Word bytes unchanged", async () => {
    const bytes = new TextEncoder().encode("not a zip");
    expect(await setDocxPageColor(bytes, "#336699")).toBe(bytes);
  });
});
