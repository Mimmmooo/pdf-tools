import { PDFDocument, PDFName, PDFNumber } from "pdf-lib";
import { orientationMatrix, swapsSides } from "../convert/imagesToPdf";
import { loadPdf } from "../pdfjs";
import { pictureKind } from "./kinds";
import type { PictureAnswer, PictureRequest } from "./pictureWorker";

/** Pictures of every format the app knows, drawn one page at a time. */

/** A file that takes longer than this is broken. */
const TOO_LONG_MS = 120_000;
/** Drawings without a size of their own are drawn this large, and small ones too. */
const DRAWING_SIDE = 1600;

const NOT_SUPPORTED = "This image format is not supported.";

function canvasOf(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Images cannot be converted on this system.");
  return { canvas, context };
}

/** A picture the web view opens, turned upright when only the file around it told how it stood. */
async function drawFile(bytes: Uint8Array, orientation = 1): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart]));
  const { width, height } = bitmap;
  const [wide, high] = swapsSides(orientation) ? [height, width] : [width, height];
  const { canvas, context } = canvasOf(wide, high);
  if (orientation > 1) {
    const [a, b, c, d, e, f] = orientationMatrix(orientation, {
      x: 0,
      y: 0,
      width: wide,
      height: high,
    });
    // The matrix is for a PDF, which counts upwards, and for a picture one unit large.
    context.transform(a / width, -b / width, -c / height, d / height, c + e, high - d - f);
  }
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}

async function drawSvg(bytes: Uint8Array): Promise<HTMLCanvasElement> {
  const image = new Image();
  const address = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "image/svg+xml" }));
  try {
    image.src = address;
    await image.decode();
    // Some web views give no size when the drawing has only a view box.
    const [wide, high] = [image.naturalWidth || 300, image.naturalHeight || 300];
    const scale = Math.max(1, DRAWING_SIDE / Math.max(wide, high));
    const { canvas, context } = canvasOf(wide * scale, high * scale);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(address);
  }
}

/** The size of a JPEG 2000 picture, which stands behind the sign that starts its data. */
function jp2Size(bytes: Uint8Array): [width: number, height: number] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 0; at + 24 < bytes.length; at += 1) {
    if (view.getUint32(at) !== 0xff4fff51) continue;
    const [right, bottom, left, top] = [8, 12, 16, 20].map((step) => view.getUint32(at + step));
    return [right - left, bottom - top];
  }
  throw new Error(NOT_SUPPORTED);
}

/** PDF files may hold JPEG 2000 pictures, so the PDF engine can open them. */
async function drawJp2(bytes: Uint8Array): Promise<HTMLCanvasElement> {
  const [width, height] = jp2Size(bytes);
  const file = await PDFDocument.create();
  const page = file.addPage([width, height]);
  const stream = file.context.stream(bytes, {
    Type: "XObject",
    Subtype: "Image",
    Filter: "JPXDecode",
    Width: PDFNumber.of(width),
    Height: PDFNumber.of(height),
  });
  page.node.setXObject(PDFName.of("Picture"), file.context.register(stream));
  page.node.set(
    PDFName.of("Contents"),
    file.context.register(file.context.stream(`${width} 0 0 ${height} 0 0 cm /Picture Do`)),
  );
  const loaded = await loadPdf(await file.save());
  try {
    const { canvas, context } = canvasOf(width, height);
    const first = await loaded.pdf.getPage(1);
    const viewport = first.getViewport({ scale: 1 });
    await first.render({ canvasContext: context, viewport, intent: "print" }).promise;
    return canvas;
  } finally {
    await loaded.destroy();
  }
}

async function unzipped(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream();
  const plain = stream.pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(plain).arrayBuffer());
}

/** Pages of a file that the decoders of the app open, away from the page. */
async function* drawWithWorker(bytes: Uint8Array): AsyncGenerator<HTMLCanvasElement> {
  const worker = new Worker(new URL("./pictureWorker.ts", import.meta.url), { type: "module" });
  try {
    for (let page = 0, pages = 1; page < pages; page += 1) {
      const answer = await new Promise<PictureAnswer>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(NOT_SUPPORTED)), TOO_LONG_MS);
        worker.onmessage = (event: MessageEvent<PictureAnswer>) => {
          clearTimeout(timer);
          resolve(event.data);
        };
        worker.onerror = () => {
          clearTimeout(timer);
          reject(new Error(NOT_SUPPORTED));
        };
        const request: PictureRequest = {
          id: page,
          page,
          ...(page === 0 && { bytes: bytes.slice() }),
        };
        worker.postMessage(request, request.bytes ? [request.bytes.buffer] : []);
      });
      if ("error" in answer) throw new Error(answer.error);
      pages = answer.pages;
      if ("file" in answer) yield await drawFile(answer.file, answer.orientation);
      else {
        const { data, width, height } = answer.picture;
        const { canvas, context } = canvasOf(width, height);
        context.putImageData(
          new ImageData(data as Uint8ClampedArray<ArrayBuffer>, width, height),
          0,
          0,
        );
        yield canvas;
      }
    }
  } finally {
    worker.terminate();
  }
}

/**
 * Every page of a picture file: a scan saved as TIFF may have many, all others have one. The web
 * view opens what it can by itself; it is quicker, but knows different formats on every system.
 */
export async function* openPicture(bytes: Uint8Array): AsyncGenerator<HTMLCanvasElement> {
  const kind = pictureKind(bytes);
  if (kind === "gzip") {
    yield* openPicture(await unzipped(bytes));
    return;
  }
  if (kind === "svg") yield await drawSvg(bytes);
  else if (kind === "jp2") yield await drawJp2(bytes);
  else {
    // Web views show only the first page of a TIFF file, and guess at the photos of cameras.
    const own = ["tiff", "raw", "simple"].includes(kind)
      ? undefined
      : await drawFile(bytes).catch(() => undefined);
    if (own) yield own;
    else if (kind === "common") throw new Error("This picture is broken and could not be opened.");
    else yield* drawWithWorker(bytes);
  }
}
