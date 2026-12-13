import { PDFDocument } from "pdf-lib";

/** Page sizes in points (1/72 inch). */
export const PAGE_SIZES = {
  a4: { label: "A4", width: 595.28, height: 841.89 },
  letter: { label: "US Letter", width: 612, height: 792 },
  legal: { label: "US Legal", width: 612, height: 1008 },
  a3: { label: "A3", width: 841.89, height: 1190.55 },
  a5: { label: "A5", width: 419.53, height: 595.28 },
} as const;

export type PageSizeName = keyof typeof PAGE_SIZES;
export type Orientation = "portrait" | "landscape" | "auto";

export interface ImagePageOptions {
  /** "fit" makes each page exactly the size of its image. */
  pageSize: PageSizeName | "fit";
  orientation: Orientation;
  /** Margin in points around the image (ignored for "fit"). */
  margin: number;
}

export const DEFAULT_IMAGE_OPTIONS: ImagePageOptions = {
  pageSize: "a4",
  orientation: "auto",
  margin: 24,
};

export interface ImagePlacement {
  pageWidth: number;
  pageHeight: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where an image of the given pixel size goes on its page: scaled to fit and centred. */
export function placeImage(
  imageWidth: number,
  imageHeight: number,
  options: ImagePageOptions,
): ImagePlacement {
  if (options.pageSize === "fit") {
    // 96 pixels per inch, so a screenshot keeps its on-screen size.
    const width = (imageWidth * 72) / 96;
    const height = (imageHeight * 72) / 96;
    return { pageWidth: width, pageHeight: height, x: 0, y: 0, width, height };
  }
  const size = PAGE_SIZES[options.pageSize];
  const landscape =
    options.orientation === "landscape" ||
    (options.orientation === "auto" && imageWidth > imageHeight);
  const pageWidth = landscape ? size.height : size.width;
  const pageHeight = landscape ? size.width : size.height;
  const margin = Math.max(0, Math.min(options.margin, pageWidth / 3, pageHeight / 3));
  const scale = Math.min(
    (pageWidth - margin * 2) / imageWidth,
    (pageHeight - margin * 2) / imageHeight,
  );
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  return {
    pageWidth,
    pageHeight,
    x: (pageWidth - width) / 2,
    y: (pageHeight - height) / 2,
    width,
    height,
  };
}

export type ImageKind = "jpg" | "png" | "other";

/** Recognise JPEG and PNG from their first bytes. */
export function imageKind(bytes: Uint8Array): ImageKind {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d
  ) {
    return "png";
  }
  return "other";
}

/** An image ready for pdf-lib: JPEG or PNG bytes. */
export interface PdfImage {
  bytes: Uint8Array;
  kind: "jpg" | "png";
}

/** One PDF with one image per page, in the given order. */
export async function imagesToPdf(
  images: PdfImage[],
  options: ImagePageOptions = DEFAULT_IMAGE_OPTIONS,
): Promise<Uint8Array> {
  if (images.length === 0) throw new Error("Choose at least one image.");
  const output = await PDFDocument.create();
  output.setProducer("PDF Studio");
  output.setCreator("PDF Studio");
  for (const image of images) {
    const embedded =
      image.kind === "jpg"
        ? await output.embedJpg(image.bytes)
        : await output.embedPng(image.bytes);
    const place = placeImage(embedded.width, embedded.height, options);
    const page = output.addPage([place.pageWidth, place.pageHeight]);
    page.drawImage(embedded, {
      x: place.x,
      y: place.y,
      width: place.width,
      height: place.height,
    });
  }
  return output.save();
}
