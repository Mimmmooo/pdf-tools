import { PDFDocument, PDFName } from "pdf-lib";

export async function removePdfMetadata(
  bytes: Uint8Array,
): Promise<Uint8Array> {
  const document = await PDFDocument.load(bytes);
  document.context.trailerInfo.Info = undefined;
  document.catalog.delete(PDFName.of("Metadata"));
  return document.save();
}
