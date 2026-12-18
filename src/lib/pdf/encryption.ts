/**
 * Whether a PDF is encrypted: protected with a password to open it, or with only an owner
 * password that limits what may be done with it. Such a PDF can be shown, but not changed and
 * saved, since its pages would have to be decrypted and encrypted again.
 */
export function isEncryptedPdf(bytes: Uint8Array): boolean {
  // The /Encrypt entry is in the trailer, or in the dictionary of a cross-reference stream,
  // both near the end of the file and never compressed. Updated files have more than one.
  const tail = bytes.subarray(Math.max(0, bytes.length - 64 * 1024));
  if (hasEncryptEntry(tail)) return true;
  return tail.length < bytes.length && hasEncryptEntry(bytes);
}

function hasEncryptEntry(bytes: Uint8Array): boolean {
  let text = "";
  for (let index = 0; index < bytes.length; index += 8192) {
    text += String.fromCharCode(...bytes.subarray(index, index + 8192));
  }
  return /\/Encrypt\s*(?:\d+\s+\d+\s+R|<<)/.test(text);
}
