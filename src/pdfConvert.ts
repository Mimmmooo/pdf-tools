import { PDFDocument } from "pdf-lib";
import type { PDFImage } from "pdf-lib";

export interface ImageInput {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}

export async function imagesToPdf(
  images: ImageInput[],
): Promise<Uint8Array> {
  if (images.length === 0) {
    throw new Error("Choose at least one PNG or JPEG image.");
  }

  const document = await PDFDocument.create();
  for (const image of images) {
    let embeddedImage: PDFImage;
    if (
      image.mimeType === "image/png" ||
      image.name.toLowerCase().endsWith(".png")
    ) {
      embeddedImage = await document.embedPng(image.bytes);
    } else if (
      image.mimeType === "image/jpeg" ||
      image.mimeType === "image/jpg" ||
      /\.jpe?g$/i.test(image.name)
    ) {
      embeddedImage = await document.embedJpg(image.bytes);
    } else {
      throw new Error(`${image.name} is not a supported PNG or JPEG image.`);
    }

    const { width, height } = embeddedImage.scale(1);
    const page = document.addPage([width, height]);
    page.drawImage(embeddedImage, {
      x: 0,
      y: 0,
      width,
      height,
    });
  }

  return document.save();
}
