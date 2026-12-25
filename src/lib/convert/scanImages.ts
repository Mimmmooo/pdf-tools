import type { PdfImage } from "./imagesToPdf";
import { imageKind } from "./imagesToPdf";
import type { ScanPixels, ScanStyle } from "../pictures/scanPhoto";
import type { ScanAnswer, ScanRequest } from "../pictures/scanWorker";

/** Photos of pages as scans, for a PDF: each page of a picture file found, straightened and cleaned. */

let worker: Worker | null | undefined;
let asked = 0;
const answers = new Map<number, (answer: ScanAnswer) => void>();

function scanner(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL("../pictures/scanWorker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<ScanAnswer>) => {
      answers.get(data.id)?.(data);
      answers.delete(data.id);
    };
    worker.onerror = () => {
      worker = null;
      for (const done of answers.values()) done({ id: -1, error: "stopped" });
      answers.clear();
    };
  } catch {
    worker = null;
  }
  return worker;
}

/** The scan of a photo, made by the worker, or here when there is none. */
async function scanned(pixels: ScanPixels, style: ScanStyle): Promise<ScanPixels> {
  const helper = scanner();
  if (helper) {
    const id = (asked += 1);
    const answer = await new Promise<ScanAnswer>((resolve) => {
      answers.set(id, resolve);
      helper.postMessage({ id, pixels, style } satisfies ScanRequest, [pixels.data.buffer]);
    });
    if ("error" in answer)
      throw new Error(`The photo could not be made into a scan. ${answer.error}`);
    return answer.pixels;
  }
  const { scanPhoto } = await import("../pictures/scanPhoto");
  return scanPhoto(pixels, style);
}

/** Every page of a picture file, upright as it is shown. */
async function* drawnPages(bytes: Uint8Array): AsyncGenerator<HTMLCanvasElement> {
  if (imageKind(bytes) !== "other") {
    // Photos are stored as the camera saw them; pictures in the web view are turned the way the
    // phone was held, in every engine.
    const url = URL.createObjectURL(new Blob([bytes as BlobPart]));
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      canvas.getContext("2d")!.drawImage(image, 0, 0);
      yield canvas;
    } finally {
      URL.revokeObjectURL(url);
    }
    return;
  }
  const { openPicture } = await import("../pictures/openPicture");
  yield* openPicture(bytes);
}

function encoded(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Uint8Array>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error("The scan could not be written."));
        else void blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)));
      },
      type,
      quality,
    );
  });
}

/** The pages of a picture file as scans in the given style, ready for pdf-lib. */
export async function scanToPdfImages(bytes: Uint8Array, style: ScanStyle): Promise<PdfImage[]> {
  const images: PdfImage[] = [];
  for await (const canvas of drawnPages(bytes)) {
    const { data, width, height } = canvas
      .getContext("2d")!
      .getImageData(0, 0, canvas.width, canvas.height);
    // Gives the memory back at once, which some web views only do much later.
    canvas.width = canvas.height = 0;
    const scan = await scanned({ data, width, height }, style);
    const out = document.createElement("canvas");
    out.width = scan.width;
    out.height = scan.height;
    out.getContext("2d")!.putImageData(new ImageData(scan.data, scan.width, scan.height), 0, 0);
    // Black and white stays sharp and small as PNG; photos and greys as JPEG.
    images.push(
      style === "bw"
        ? { bytes: await encoded(out, "image/png", 1), kind: "png" }
        : { bytes: await encoded(out, "image/jpeg", 0.9), kind: "jpg" },
    );
    out.width = out.height = 0;
  }
  return images;
}
