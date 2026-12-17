import JSZip from "jszip";

/** Elements that come before <w:displayBackgroundShape/> in Word's settings.xml (schema order). */
const SETTINGS_BEFORE = [
  "w:writeProtection",
  "w:view",
  "w:zoom",
  "w:removePersonalInformation",
  "w:removeDateAndTime",
  "w:doNotDisplayPageBoundaries",
];

/** Insert `element` into settings.xml at the place Word's schema expects it. */
export function addDisplayBackgroundShape(settings: string): string {
  if (settings.includes("<w:displayBackgroundShape")) return settings;
  let insertAt = -1;
  for (const name of SETTINGS_BEFORE) {
    const pattern = new RegExp(`<${name}\\b[^>]*?(?:/>|>[\\s\\S]*?</${name}>)`, "g");
    for (const match of settings.matchAll(pattern)) {
      insertAt = Math.max(insertAt, (match.index ?? 0) + match[0].length);
    }
  }
  if (insertAt === -1) {
    const open = /<w:settings\b[^>]*>/.exec(settings);
    if (!open) return settings;
    insertAt = open.index + open[0].length;
  }
  return `${settings.slice(0, insertAt)}<w:displayBackgroundShape/>${settings.slice(insertAt)}`;
}

/** Give document.xml a page colour (<w:background> must be the first child of w:document). */
export function addPageBackground(document: string, color: string): string {
  const hex = color.replace(/^#/, "").toUpperCase();
  const cleaned = document.replace(/<w:background\b[^>]*?(?:\/>|>[\s\S]*?<\/w:background>)/, "");
  return cleaned.replace(/(<w:document\b[^>]*>)/, `$1<w:background w:color="${hex}"/>`);
}

/**
 * Set the page colour of a Word document. LibreOffice's HTML import has no page colour, so the
 * converted .docx is patched afterwards. Returns the input unchanged if it is not a .docx.
 */
export async function setDocxPageColor(bytes: Uint8Array, color: string): Promise<Uint8Array> {
  if (!/^#?[0-9a-f]{6}$/i.test(color)) return bytes;
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    return bytes;
  }
  const documentFile = zip.file("word/document.xml");
  if (!documentFile) return bytes;
  zip.file("word/document.xml", addPageBackground(await documentFile.async("string"), color));
  const settingsFile = zip.file("word/settings.xml");
  if (settingsFile) {
    zip.file("word/settings.xml", addDisplayBackgroundShape(await settingsFile.async("string")));
  }
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
