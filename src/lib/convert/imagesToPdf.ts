import {
  concatTransformationMatrix,
  drawObject,
  PDFDocument,
  popGraphicsState,
  pushGraphicsState,
} from "pdf-lib";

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

/**
 * The EXIF orientation of a JPEG photo (1 to 8), or 1 when it has none. Cameras store the picture
 * as the sensor saw it and only note how the phone was held; viewers turn it accordingly.
 */
export function jpegOrientation(bytes: Uint8Array): number {
  if (imageKind(bytes) !== "jpg") return 1;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  while (offset + 4 <= bytes.length && bytes[offset] === 0xff) {
    const marker = bytes[offset + 1];
    // Start of scan or end of image: no more headers.
    if (marker === 0xda || marker === 0xd9) break;
    const length = view.getUint16(offset + 2);
    const start = offset + 4;
    const isExif =
      marker === 0xe1 &&
      start + 14 <= bytes.length &&
      view.getUint32(start) === 0x45786966 && // "Exif"
      view.getUint16(start + 4) === 0;
    if (isExif) {
      const tiff = start + 6;
      const little = view.getUint16(tiff) === 0x4949;
      const word = (at: number) => view.getUint16(at, little);
      if (word(tiff + 2) !== 42) return 1;
      const directory = tiff + view.getUint32(tiff + 4, little);
      if (directory + 2 > bytes.length) return 1;
      const count = word(directory);
      for (let index = 0; index < count; index += 1) {
        const entry = directory + 2 + index * 12;
        if (entry + 12 > bytes.length) return 1;
        if (word(entry) === 0x0112) {
          const value = word(entry + 8);
          return value >= 1 && value <= 8 ? value : 1;
        }
      }
      return 1;
    }
    offset = start + length - 2;
  }
  return 1;
}

/** Orientations 5 to 8 turn the picture by a quarter, so width and height swap. */
export const swapsSides = (orientation: number) => orientation >= 5 && orientation <= 8;

/**
 * The PDF matrix that draws an image, stored as the camera saw it, upright into the box at (x, y)
 * of the given width and height.
 */
export function orientationMatrix(
  orientation: number,
  box: { x: number; y: number; width: number; height: number },
): [number, number, number, number, number, number] {
  // Where the image's own x (u) and y (v, upwards) go across (X) and down (Y) the box, from 0 to 1.
  const map: Record<number, [number, number, number, number, number, number]> = {
    1: [1, 0, 0, 0, -1, 1],
    2: [-1, 0, 1, 0, -1, 1],
    3: [-1, 0, 1, 0, 1, 0],
    4: [1, 0, 0, 0, 1, 0],
    5: [0, -1, 1, 1, 0, 0],
    6: [0, 1, 0, 1, 0, 0],
    7: [0, 1, 0, -1, 0, 1],
    8: [0, -1, 1, -1, 0, 1],
  };
  const [xu, xv, x0, yu, yv, y0] = map[orientation] ?? map[1];
  const { x, y, width, height } = box;
  return [
    width * xu,
    -height * yu,
    width * xv,
    -height * yv,
    x + width * x0,
    y + height * (1 - y0),
  ];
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
    const orientation = image.kind === "jpg" ? jpegOrientation(image.bytes) : 1;
    const turned = swapsSides(orientation);
    const place = placeImage(
      turned ? embedded.height : embedded.width,
      turned ? embedded.width : embedded.height,
      options,
    );
    const page = output.addPage([place.pageWidth, place.pageHeight]);
    if (orientation === 1) {
      page.drawImage(embedded, {
        x: place.x,
        y: place.y,
        width: place.width,
        height: place.height,
      });
    } else {
      const name = page.node.newXObject("Image", embedded.ref);
      page.pushOperators(
        pushGraphicsState(),
        concatTransformationMatrix(...orientationMatrix(orientation, place)),
        drawObject(name),
        popGraphicsState(),
      );
    }
  }
  return output.save();
}
