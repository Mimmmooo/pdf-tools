import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";

export async function addWatermark(
  bytes: Uint8Array,
  text: string,
): Promise<Uint8Array> {
  const watermark = text.trim();
  if (!watermark) throw new Error("Enter watermark text first.");

  const document = await PDFDocument.load(bytes);
  const font = await document.embedFont(StandardFonts.HelveticaBold);

  for (const page of document.getPages()) {
    const { width, height } = page.getSize();
    const fontSize = Math.max(24, Math.min(54, width / 12));
    const textWidth = font.widthOfTextAtSize(watermark, fontSize);
    page.drawText(watermark, {
      x: Math.max(18, (width - textWidth) / 2),
      y: height / 2,
      size: fontSize,
      font,
      color: rgb(0.48, 0.53, 0.62),
      opacity: 0.22,
      rotate: degrees(-35),
    });
  }

  return document.save();
}

export async function addPageNumbers(
  bytes: Uint8Array,
): Promise<Uint8Array> {
  const document = await PDFDocument.load(bytes);
  const font = await document.embedFont(StandardFonts.Helvetica);
  const pages = document.getPages();
  const total = pages.length;

  pages.forEach((page, index) => {
    const label = `Page ${index + 1} of ${total}`;
    const fontSize = 9;
    const textWidth = font.widthOfTextAtSize(label, fontSize);
    page.drawText(label, {
      x: (page.getWidth() - textWidth) / 2,
      y: 22,
      size: fontSize,
      font,
      color: rgb(0.38, 0.42, 0.49),
    });
  });

  return document.save();
}

export async function addTextAnnotation(
  bytes: Uint8Array,
  pageNumber: number,
  text: string,
): Promise<Uint8Array> {
  const annotation = text.trim();
  if (!annotation) throw new Error("Enter annotation text first.");

  const document = await PDFDocument.load(bytes);
  if (
    !Number.isInteger(pageNumber) ||
    pageNumber < 1 ||
    pageNumber > document.getPageCount()
  ) {
    throw new RangeError(
      `Page number must be between 1 and ${document.getPageCount()}.`,
    );
  }

  const page = document.getPage(pageNumber - 1);
  const font = await document.embedFont(StandardFonts.Helvetica);
  page.drawText(annotation, {
    x: 48,
    y: 48,
    size: 12,
    font,
    color: rgb(0.12, 0.28, 0.68),
    maxWidth: Math.max(80, page.getWidth() - 96),
    lineHeight: 16,
  });

  return document.save();
}
