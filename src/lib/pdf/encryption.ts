/**
 * Whether a PDF is encrypted: protected with a password to open it, or with only an owner
 * password that limits what may be done with it. Such a PDF can be shown, but not changed and
 * saved, since its pages would have to be decrypted and encrypted again.
 */
export function isEncryptedPdf(bytes: Uint8Array): boolean {
  // The /Encrypt entry is in the trailer, or in the dictionary of a cross-reference stream,
  // never compressed: near the end of the file, and near its start in files made for the web.
  // Updated files have more than one.
  const tail = bytes.subarray(Math.max(0, bytes.length - 64 * 1024));
  if (hasEncryptEntry(tail) || hasEncryptEntry(bytes.subarray(0, 1024 * 1024))) return true;
  return bytes.length > tail.length + 1024 * 1024 && hasEncryptEntry(bytes);
}

const NAME = Array.from("/Encrypt", (letter) => letter.charCodeAt(0));
const AFTER = /^\/Encrypt\s*(?:\d+\s+\d+\s+R|<<)/;

/** Finds the entry byte by byte: a whole large file as one string would take seconds. */
function hasEncryptEntry(bytes: Uint8Array): boolean {
  // The "E" is looked for with the browser's own fast search; the rest is checked by hand.
  for (let at = bytes.indexOf(0x45, 1); at >= 1; at = bytes.indexOf(0x45, at + 1)) {
    const start = at - 1;
    if (NAME.some((code, index) => bytes[start + index] !== code)) continue;
    const text = String.fromCharCode(...bytes.subarray(start, start + 40));
    if (AFTER.test(text)) return true;
  }
  return false;
}
