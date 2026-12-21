/// <reference lib="webworker" />
import type { Ifd } from "utif2";
import { pictureKind } from "./kinds";
import { emptyPicture, largestJpeg, readSimple } from "./simple";
import type { DecodedPicture } from "./simple";
import { upright } from "./turned";

/**
 * Opens pictures that the web view cannot, away from the page so that it stays smooth. A file is
 * sent once and then asked for page by page: a long scan would not fit in memory as pixels.
 */
export type PictureRequest = { id: number; bytes?: Uint8Array; page: number };

export type PictureAnswer = { id: number } & (
  | { error: string }
  | { pages: number; picture: DecodedPicture }
  /** A photo or picture file that the web view opens. */
  | { pages: 1; file: Uint8Array; orientation: number }
);

type Pages = { pages: number; read: (page: number) => Promise<Found> | Found };
type Found = DecodedPicture | { file: Uint8Array; orientation: number };

const numberIn = (ifd: Ifd, tag: number) => Number(ifd[`t${tag}`]?.[0] ?? 0);

/** The ready photo in a camera's file. */
function photoIn(bytes: Uint8Array, orientation: number): Pages {
  const found = largestJpeg(bytes);
  if (!found) throw new Error("There is no photo in this file that can be shown.");
  return { pages: 1, read: () => ({ file: bytes.slice(found.from), orientation }) };
}

/** Tags that only the files of cameras have: the version of DNG, and the pattern of the sensor. */
const isFromCamera = (ifd: Ifd): boolean =>
  ifd.t50706 !== undefined ||
  ifd.t33422 !== undefined ||
  [32803, 34892].includes(numberIn(ifd, 262)) ||
  [32767, 34713].includes(numberIn(ifd, 259)) ||
  (ifd.subIFD ?? []).some(isFromCamera);

async function openTiff(bytes: Uint8Array): Promise<Pages> {
  // The library looks for optional parts of itself in `window`, which workers do not have.
  Object.assign(self, { window: self });
  const { default: UTIF } = await import("utif2");
  const file = bytes.buffer as ArrayBuffer;
  const all = UTIF.decode(file);
  const isCanon = bytes[8] === 0x43 && bytes[9] === 0x52;
  if (isCanon || all.some(isFromCamera)) return photoIn(bytes, numberIn(all[0], 274));
  const isPicture = (ifd: Ifd) => ifd.t256 !== undefined && ifd.t257 !== undefined;
  // Small versions of a page and masks are not pages.
  const pages = all.filter((ifd) => isPicture(ifd) && (numberIn(ifd, 254) & 5) === 0);
  const shown = pages.length > 0 ? pages : all.filter(isPicture);
  if (shown.length === 0) throw new Error("There is no picture in this file.");
  return {
    pages: shown.length,
    read: (page) => {
      const ifd = shown[page];
      emptyPicture(numberIn(ifd, 256), numberIn(ifd, 257));
      if (numberIn(ifd, 284) === 2 && numberIn(ifd, 277) > 1) {
        throw new Error("This TIFF file keeps its colours apart, which is not supported.");
      }
      UTIF.decodeImage(file, ifd, all);
      const { width, height } = ifd;
      const data = new Uint8ClampedArray(UTIF.toRGBA8(ifd).buffer);
      delete ifd.data;
      return upright({ data, width, height }, numberIn(ifd, 274));
    },
  };
}

async function openHeif(bytes: Uint8Array): Promise<Pages> {
  const { default: start } = await import("libheif-js/libheif-wasm/libheif-bundle.mjs");
  const heif = start();
  await heif.ready;
  const images = new heif.HeifDecoder().decode(bytes);
  if (images.length === 0) throw new Error("There is no picture in this file.");
  const image = images.find((one) => one.is_primary()) ?? images[0];
  return {
    pages: 1,
    read: () =>
      new Promise((resolve, reject) => {
        const picture = emptyPicture(image.get_width(), image.get_height());
        image.display(picture, (filled) => {
          images.forEach((one) => one.free());
          if (filled) resolve(picture);
          else reject(new Error("This picture could not be read."));
        });
      }),
  };
}

async function openJxl(bytes: Uint8Array): Promise<Pages> {
  const { default: start, JxlImage } = await import("jxl-oxide-wasm");
  await start();
  const image = new JxlImage();
  image.forceSrgb = true;
  image.feedBytes(bytes);
  if (!image.tryInit()) throw new Error("This picture is not complete.");
  return {
    pages: 1,
    read: () => {
      const file = image.render().encodeToPng();
      image.free();
      return { file, orientation: 1 };
    },
  };
}

async function open(bytes: Uint8Array): Promise<Pages> {
  const kind = pictureKind(bytes);
  if (kind === "tiff") return openTiff(bytes);
  if (kind === "raw") return photoIn(bytes, 1);
  if (kind === "heif") return openHeif(bytes);
  if (kind === "jxl") return openJxl(bytes);
  const picture = readSimple(bytes);
  if (!picture) throw new Error("This image format is not supported.");
  return { pages: 1, read: () => picture };
}

let opened: Promise<Pages> | undefined;

self.onmessage = async ({ data: { id, bytes, page } }: MessageEvent<PictureRequest>) => {
  const answer = (message: PictureAnswer, moved: Transferable[] = []) =>
    self.postMessage(message, moved);
  try {
    if (bytes) opened = open(bytes);
    const { pages, read } = await opened!;
    const found = await read(page);
    if ("file" in found) answer({ id, pages: 1, ...found }, [found.file.buffer]);
    else answer({ id, pages, picture: found }, [found.data.buffer]);
  } catch (error) {
    answer({ id, error: error instanceof Error ? error.message : String(error) });
  }
};
