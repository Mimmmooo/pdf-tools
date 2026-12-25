import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
} from "pdf-lib";
import type { PDFContext, PDFObject } from "pdf-lib";
import { looksPhotographic } from "../convert/imageEncoders";
import { isEncryptedPdf } from "./encryption";

/**
 * A PDF made smaller by making its pictures smaller: those sharper than the page can show are
 * shrunk, and photos are saved again as JPEG. Text, drawings, links and forms stay as they are.
 */

/** How much smaller: pictures this sharp at most, and photos saved at this JPEG quality. */
export const SQUEEZES = {
  light: { label: "A little", hint: "Pictures stay sharp for printing.", dpi: 220, quality: 0.82 },
  balanced: {
    label: "Balanced",
    hint: "Good on screen and for most printing. Best for sending.",
    dpi: 150,
    quality: 0.72,
  },
  strong: {
    label: "Smallest",
    hint: "For the screen only: pictures look softer.",
    dpi: 96,
    quality: 0.6,
  },
} as const;
export type Squeeze = keyof typeof SQUEEZES;

export interface Compressed {
  bytes: Uint8Array;
  /** Pictures made smaller. */
  pictures: number;
}

type Progress = (done: number, total: number) => void;

/** Each picture of the pages with the most pixels it needs: as many as the largest page shows. */
function picturesOf(document: PDFDocument, dpi: number): Map<PDFRef, number> {
  const pictures = new Map<PDFRef, number>();
  const context = document.context;
  const seen = new Set<PDFDict>();
  const visit = (resources: PDFObject | undefined, most: number) => {
    const dict = resources && context.lookup(resources);
    if (!(dict instanceof PDFDict) || seen.has(dict)) return;
    seen.add(dict);
    const objects = context.lookup(dict.get(PDFName.of("XObject")));
    if (!(objects instanceof PDFDict)) return;
    for (const [, value] of objects.entries()) {
      if (!(value instanceof PDFRef)) continue;
      const object = context.lookup(value);
      if (!(object instanceof PDFRawStream)) continue;
      const subtype = object.dict.get(PDFName.of("Subtype"));
      if (subtype === PDFName.of("Image")) {
        pictures.set(value, Math.max(pictures.get(value) ?? 0, most));
      } else if (subtype === PDFName.of("Form")) {
        // Drawings kept apart, such as a logo on every page, have pictures of their own.
        visit(object.dict.get(PDFName.of("Resources")), most);
      }
    }
  };
  for (const page of document.getPages()) {
    const { width, height } = page.getSize();
    seen.clear();
    visit(page.node.Resources(), Math.ceil((Math.max(width, height) / 72) * dpi));
  }
  return pictures;
}

const nameOf = (context: PDFContext, value: PDFObject | undefined) => {
  const object = value && context.lookup(value);
  return object instanceof PDFName ? object.asString() : undefined;
};
const numberOf = (context: PDFContext, value: PDFObject | undefined) => {
  const object = value && context.lookup(value);
  return object instanceof PDFNumber ? object.asNumber() : undefined;
};

/** How many colours a picture has, 1 or 3, when it is grey or RGB; null for any other kind. */
function channelsOf(context: PDFContext, dict: PDFDict): 1 | 3 | null {
  const space = context.lookup(dict.get(PDFName.of("ColorSpace")));
  if (space instanceof PDFName) {
    if (space === PDFName.of("DeviceRGB")) return 3;
    if (space === PDFName.of("DeviceGray")) return 1;
    return null;
  }
  // [/ICCBased stream]: a colour profile, with its number of colours.
  if (
    space instanceof PDFArray &&
    space.size() === 2 &&
    nameOf(context, space.get(0)) === "/ICCBased"
  ) {
    const profile = context.lookup(space.get(1));
    const count =
      profile instanceof PDFRawStream && numberOf(context, profile.dict.get(PDFName.of("N")));
    return count === 1 ? 1 : count === 3 ? 3 : null;
  }
  return null;
}

/** The one filter of a picture, if it has just one. */
function filterOf(context: PDFContext, dict: PDFDict): string | null {
  const filter = context.lookup(dict.get(PDFName.of("Filter")));
  if (filter instanceof PDFName) return filter.asString();
  if (filter instanceof PDFArray && filter.size() === 1)
    return nameOf(context, filter.get(0)) ?? null;
  return null;
}

/** Rows of a PNG-predicted picture as they were before: each row starts with how it was saved. */
function unpredicted(data: Uint8Array, width: number, height: number, channels: number) {
  const row = width * channels;
  const out = new Uint8Array(row * height);
  for (let y = 0; y < height; y += 1) {
    const kind = data[y * (row + 1)];
    const from = y * (row + 1) + 1;
    for (let x = 0; x < row; x += 1) {
      const left = x >= channels ? out[y * row + x - channels] : 0;
      const up = y > 0 ? out[(y - 1) * row + x] : 0;
      const corner = x >= channels && y > 0 ? out[(y - 1) * row + x - channels] : 0;
      let add = 0;
      if (kind === 1) add = left;
      else if (kind === 2) add = up;
      else if (kind === 3) add = (left + up) >> 1;
      else if (kind === 4) {
        const guess = left + up - corner;
        const [a, b, c] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)];
        add = a <= b && a <= c ? left : b <= c ? up : corner;
      }
      out[y * row + x] = (data[from + x] + add) & 255;
    }
  }
  return out;
}

/**
 * A JPEG without its camera notes: PDF programs draw it as it is stored, while web views would
 * turn it the way the camera says it was held.
 */
export function withoutExif(bytes: Uint8Array): Uint8Array {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes;
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let at = 2;
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1];
    // From the start of the picture data on, everything is kept as it is.
    if (marker === 0xda) break;
    const length = (bytes[at + 2] << 8) | bytes[at + 3];
    const end = at + 2 + length;
    const exif =
      marker === 0xe1 &&
      bytes[at + 4] === 0x45 &&
      bytes[at + 5] === 0x78 &&
      bytes[at + 6] === 0x69 &&
      bytes[at + 7] === 0x66;
    if (!exif) parts.push(bytes.subarray(at, end));
    at = end;
  }
  if (parts.length === 1 && at === 2) return bytes;
  parts.push(bytes.subarray(at));
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let to = 0;
  for (const part of parts) {
    out.set(part, to);
    to += part.length;
  }
  return out;
}

/** The pixels of a picture on a canvas, or null when it is of a kind that is left alone. */
async function drawn(
  context: PDFContext,
  stream: PDFRawStream,
): Promise<{ canvas: HTMLCanvasElement; jpeg: boolean; channels: 1 | 3 } | null> {
  const { dict } = stream;
  const get = (key: string) => dict.get(PDFName.of(key));
  // Masks, see-through colours, inverted colours and other ways of drawing stay as they are.
  if (context.lookup(get("ImageMask"))?.toString() === "true") return null;
  if (get("Mask") || get("Decode") || get("SMaskInData")) return null;
  const channels = channelsOf(context, dict);
  const width = numberOf(context, get("Width"));
  const height = numberOf(context, get("Height"));
  if (!channels || !width || !height || numberOf(context, get("BitsPerComponent")) !== 8)
    return null;
  const filter = filterOf(context, dict);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const draw = canvas.getContext("2d")!;
  if (filter === "/DCTDecode") {
    const bitmap = await createImageBitmap(
      new Blob([withoutExif(stream.contents) as BlobPart], { type: "image/jpeg" }),
    );
    if (bitmap.width !== width || bitmap.height !== height) {
      bitmap.close();
      return null;
    }
    draw.drawImage(bitmap, 0, 0);
    bitmap.close();
    return { canvas, jpeg: true, channels };
  }
  if (filter !== "/FlateDecode") return null;
  const parms = context.lookup(get("DecodeParms"));
  const predictor =
    parms instanceof PDFDict ? (numberOf(context, parms.get(PDFName.of("Predictor"))) ?? 1) : 1;
  if (predictor !== 1 && predictor < 10) return null;
  if (parms instanceof PDFDict) {
    const colors = numberOf(context, parms.get(PDFName.of("Colors"))) ?? 1;
    const columns = numberOf(context, parms.get(PDFName.of("Columns"))) ?? 1;
    const bits = numberOf(context, parms.get(PDFName.of("BitsPerComponent"))) ?? 8;
    if (predictor >= 10 && (colors !== channels || columns !== width || bits !== 8)) return null;
  }
  const raw = decodePDFRawStream(stream).decode();
  const expected = width * height * channels;
  const data = predictor >= 10 ? unpredicted(raw, width, height, channels) : raw;
  if (data.length < expected) return null;
  const pixels = draw.createImageData(width, height);
  for (let at = 0, to = 0; at < expected; at += channels, to += 4) {
    pixels.data[to] = data[at];
    pixels.data[to + 1] = data[channels === 3 ? at + 1 : at];
    pixels.data[to + 2] = data[channels === 3 ? at + 2 : at];
    pixels.data[to + 3] = 255;
  }
  draw.putImageData(pixels, 0, 0);
  return { canvas, jpeg: false, channels };
}

function jpegOf(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Uint8Array | null>((resolve) =>
    canvas.toBlob(
      (blob) => {
        if (!blob || blob.type !== "image/jpeg") resolve(null);
        else void blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)));
      },
      "image/jpeg",
      quality,
    ),
  );
}

/** The canvas at most `most` pixels on its longer side, shrunk smoothly. */
function shrunk(canvas: HTMLCanvasElement, most: number): HTMLCanvasElement {
  const scale = most / Math.max(canvas.width, canvas.height);
  if (scale >= 1) return canvas;
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(canvas.width * scale));
  out.height = Math.max(1, Math.round(canvas.height * scale));
  const draw = out.getContext("2d")!;
  draw.imageSmoothingEnabled = true;
  draw.imageSmoothingQuality = "high";
  draw.drawImage(canvas, 0, 0, out.width, out.height);
  return out;
}

/** The PDF with smaller pictures; the PDF as it was when nothing could be made smaller. */
export async function compressPdf(
  bytes: Uint8Array,
  squeeze: Squeeze,
  progress: Progress = () => undefined,
): Promise<Compressed> {
  const { dpi, quality } = SQUEEZES[squeeze];
  if (isEncryptedPdf(bytes)) {
    throw new Error("This PDF is protected with a password, so it cannot be made smaller.");
  }
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  const context = document.context;
  const pictures = [...picturesOf(document, dpi)];
  let changed = 0;
  for (const [index, [ref, most]] of pictures.entries()) {
    progress(index + 1, pictures.length);
    // Lets the window draw between pictures.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const stream = context.lookup(ref);
    if (!(stream instanceof PDFRawStream)) continue;
    try {
      const picture = await drawn(context, stream);
      if (!picture) continue;
      const { canvas, jpeg, channels } = picture;
      const small = shrunk(canvas, most);
      const smaller = small !== canvas;
      // A colour profile is kept with the colours; grey becomes RGB in a JPEG from the web view.
      const space = stream.dict.get(PDFName.of("ColorSpace"));
      const keep = stream.dict.clone(context);
      for (const key of ["Filter", "DecodeParms", "Length", "Width", "Height", "ColorSpace"]) {
        keep.delete(PDFName.of(key));
      }
      keep.set(PDFName.of("Width"), PDFNumber.of(small.width));
      keep.set(PDFName.of("Height"), PDFNumber.of(small.height));
      let next: PDFRawStream | null = null;
      const draw = small.getContext("2d")!;
      const pixels = draw.getImageData(0, 0, small.width, small.height);
      // Photos become JPEG; text, charts and screenshots keep sharp edges, only fewer pixels.
      if (jpeg || looksPhotographic(pixels)) {
        const file = await jpegOf(small, quality);
        if (file) {
          keep.set(
            PDFName.of("ColorSpace"),
            channels === 3 && space ? space : PDFName.of("DeviceRGB"),
          );
          keep.set(PDFName.of("Filter"), PDFName.of("DCTDecode"));
          next = PDFRawStream.of(keep, file);
        }
      } else if (smaller) {
        const raw = new Uint8Array(small.width * small.height * channels);
        for (let at = 0, to = 0; to < raw.length; at += 4, to += channels) {
          raw[to] = pixels.data[at];
          if (channels === 3) {
            raw[to + 1] = pixels.data[at + 1];
            raw[to + 2] = pixels.data[at + 2];
          }
        }
        if (space) keep.set(PDFName.of("ColorSpace"), space);
        next = context.flateStream(raw, {}) as PDFRawStream;
        for (const [key, value] of keep.entries()) next.dict.set(key, value);
      }
      canvas.width = canvas.height = 0;
      small.width = small.height = 0;
      // Only what is smaller replaces the picture.
      if (next && next.contents.length < stream.contents.length * 0.9) {
        context.assign(ref, next);
        changed += 1;
      }
    } catch {
      // A picture that cannot be read stays as it is.
    }
  }
  if (changed === 0) return { bytes, pictures: 0 };
  const saved = await document.save({ useObjectStreams: true });
  return saved.length < bytes.length ? { bytes: saved, pictures: changed } : { bytes, pictures: 0 };
}
