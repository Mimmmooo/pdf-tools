export function isPdfFile(name: string, mimeType: string): boolean {
  const hasPdfExtension = name.toLowerCase().endsWith(".pdf");
  const normalizedMimeType = mimeType.split(";", 1)[0].trim().toLowerCase();
  const hasCompatibleMimeType =
    normalizedMimeType === "" || normalizedMimeType === "application/pdf";

  return hasPdfExtension && hasCompatibleMimeType;
}

export function isPdfPath(path: string): boolean {
  return path.toLowerCase().endsWith(".pdf");
}

/** True when the `%PDF-` marker appears within the first kilobyte. */
export function looksLikePdf(bytes: Uint8Array): boolean {
  const end = Math.min(bytes.length, 1024) - 4;
  for (let index = 0; index < end; index += 1) {
    if (
      bytes[index] === 0x25 &&
      bytes[index + 1] === 0x50 &&
      bytes[index + 2] === 0x44 &&
      bytes[index + 3] === 0x46 &&
      bytes[index + 4] === 0x2d
    ) {
      return true;
    }
  }
  return false;
}

export function fileNameFromPath(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}
