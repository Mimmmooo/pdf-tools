import { imageKind, jpegOrientation } from "./convert/imagesToPdf";
import { toPdfImages } from "./convert/pdfExport";

export interface InsertedPicture {
  /** PNG or JPEG data URL. */
  src: string;
  /** Size in pixels, the right way up. */
  width: number;
  height: number;
}

const toDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("The picture could not be read."));
    reader.readAsDataURL(blob);
  });

async function load(src: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = src;
  try {
    await image.decode();
  } catch {
    throw new Error("This picture could not be opened.");
  }
  return image;
}

/** A picture file as a JPEG or PNG that stands upright, ready to place on a page. */
export async function readPicture(bytes: Uint8Array): Promise<InsertedPicture> {
  const [{ bytes: data, kind }] = await toPdfImages(bytes, 1);
  const type = kind === "jpg" ? "image/jpeg" : "image/png";
  const src = await toDataUrl(new Blob([data as BlobPart], { type }));
  const image = await load(src);
  const [width, height] = [image.naturalWidth, image.naturalHeight];
  if (imageKind(data) !== "jpg" || jpegOrientation(data) === 1) return { src, width, height };
  // A photo taken with the phone held sideways: the browser turns it, a PDF would not.
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")?.drawImage(image, 0, 0);
  return { src: canvas.toDataURL("image/jpeg", 0.93), width, height };
}

/** The size in points of an inserted picture: as on screen, but within the page. */
export function pictureSize(
  picture: { width: number; height: number },
  page: { width: number; height: number },
): [width: number, height: number] {
  const natural = 72 / 96;
  const scale = Math.min(
    natural,
    (page.width * 0.6) / picture.width,
    (page.height * 0.5) / picture.height,
  );
  return [picture.width * scale, picture.height * scale];
}
