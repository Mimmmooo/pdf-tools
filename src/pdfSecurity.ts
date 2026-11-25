import { PDFDocument } from "pdf-lib";

export async function removePdfMetadata(
  bytes: Uint8Array,
): Promise<Uint8Array> {
  const document = await PDFDocument.load(bytes);
  document.setTitle("");
  document.setAuthor("");
  document.setSubject("");
  document.setKeywords([]);
  document.setCreator("");
  document.setProducer("");
  document.setCreationDate(new Date(0));
  document.setModificationDate(new Date(0));
  return document.save();
}
