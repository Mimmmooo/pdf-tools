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
