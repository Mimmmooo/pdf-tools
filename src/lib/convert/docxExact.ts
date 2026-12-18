import JSZip from "jszip";

/**
 * LibreOffice's "Exact layout" .docx puts every line of the PDF in its own text box, and every
 * coloured area (the page itself, highlights, table shading) in a shape. Three things in that file
 * hide or move the text in Word and in LibreOffice itself:
 *
 * - the text boxes are "behind text", so…
 * - …the coloured shapes, which have no stacking order of their own, cover them;
 * - everything is placed from the page's corner, but measured from inside the page margins, so
 *   the whole page slides down and to the right by the margin.
 *
 * This puts the text boxes in front, the shapes behind (in their original order) and the margins
 * at zero.
 */
export function fixExactLayoutXml(document: string): string {
  // Text boxes in front of everything.
  let xml = document.replace(
    /<wp:anchor\b[^>]*>(?:(?!<\/wp:anchor>)[\s\S])*?<\/wp:anchor>/g,
    (anchor) =>
      anchor.includes('txBox="1"')
        ? anchor.replace(/^(<wp:anchor\b[^>]*?)behindDoc="1"/, '$1behindDoc="0"')
        : anchor,
  );

  // Coloured shapes behind the text. Shapes inside mc:Fallback copy a drawing that is placed
  // already, so they are left alone.
  let order = 0;
  xml = xml
    .split(/(<mc:Fallback>[\s\S]*?<\/mc:Fallback>)/)
    .map((part) =>
      part.startsWith("<mc:Fallback>")
        ? part
        : part.replace(
            /(<v:shape\b[^>]*?\bfillcolor="[^"]*"[^>]*?\bstyle=")(?![^"]*z-index)/g,
            (start: string) => `${start}z-index:${(order += 1) - 1_000_000};`,
          ),
    )
    .join("");

  // No page margins: positions are measured from the page's corner, as in the PDF.
  return xml.replace(/<w:pgMar\b[^>]*\/>/g, (margins) =>
    margins.replace(/\bw:(left|right|top|bottom|header|footer)="\d+"/g, 'w:$1="0"'),
  );
}

/**
 * Bullets and ticks that Word writes with the Symbol or Wingdings font are, in the PDF, letters of
 * the Private Use Area. LibreOffice copies them as they are, and they show as empty boxes (or not
 * at all) in any font but the original. These are the real characters.
 */
const SYMBOL_CHARACTERS: Record<string, string> = {
  "\uf0b7": "\u2022", // Symbol bullet •
  "\uf0a7": "\u25aa", // Wingdings square bullet ▪
  "\uf06e": "\u25a0", // Wingdings black square ■
  "\uf071": "\u2751", // Wingdings shadowed square ❑
  "\uf076": "\u2756", // Wingdings diamond ❖
  "\uf0d8": "\u27a2", // Wingdings arrowhead ➢
  "\uf0fc": "\u2713", // Wingdings tick ✓
  "\uf0e0": "\u2192", // Symbol arrow →
};

/** Replace Symbol and Wingdings letters with the characters they draw. */
export function fixSymbolText(xml: string): string {
  return xml.replace(
    /[\uf06e\uf071\uf076\uf0a7\uf0b7\uf0d8\uf0e0\uf0fc]/g,
    (char) => SYMBOL_CHARACTERS[char],
  );
}

/** The parts of an Office or OpenDocument file that hold its text. */
const TEXT_PARTS = /^(word\/document\.xml|ppt\/slides\/slide\d+\.xml|content\.xml)$/;

/**
 * Tidy a document LibreOffice made from a PDF: real bullet characters everywhere, and for a
 * .docx the layout fixes of {@link fixExactLayoutXml}. Returns the input unchanged if it is not a
 * zipped document.
 */
export async function fixPdfImport(bytes: Uint8Array): Promise<Uint8Array> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    return bytes;
  }
  const parts = Object.keys(zip.files).filter((name) => TEXT_PARTS.test(name));
  if (!parts.length) return bytes;
  for (const name of parts) {
    let xml = fixSymbolText(await zip.file(name)!.async("string"));
    if (name === "word/document.xml") xml = fixExactLayoutXml(xml);
    zip.file(name, xml);
  }
  // The file type marker of an OpenDocument file must stay first and uncompressed.
  const mimetype = zip.file("mimetype");
  if (mimetype) zip.file("mimetype", await mimetype.async("string"), { compression: "STORE" });
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
