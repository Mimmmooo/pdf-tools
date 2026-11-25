export function isPdfFile(name: string, mimeType: string): boolean {
  const hasPdfExtension = name.toLowerCase().endsWith(".pdf");
  const hasCompatibleMimeType = mimeType === "" || mimeType === "application/pdf";

  return hasPdfExtension && hasCompatibleMimeType;
}
