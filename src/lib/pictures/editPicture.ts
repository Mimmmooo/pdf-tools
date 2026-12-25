import type { Box, ImageAnnotation } from "../annotations";

/** A new look for a whole picture. */
export type PictureLook = "grey" | "blackWhite" | "brighter" | "darker" | "contrast" | "clearWhite";

/** A change to a picture's pixels, as it stands upright on the page. */
export type PictureEdit =
  /** Keep a part: left, top, right and bottom as shares of its width and height, from 0 to 1. */
  | { kind: "crop"; part: [number, number, number, number] }
  | { kind: "turn"; clockwise: boolean }
  /** Mirror it: "across" swaps left and right, "upDown" top and bottom. */
  | { kind: "flip"; way: "across" | "upDown" }
  | { kind: "look"; look: PictureLook };

/** Pixels that are this light on every side are taken for white paper. */
const WHITE = 235;
/** From here on up to WHITE, they fade out, so letters keep soft edges. */
const NEAR_WHITE = 205;

async function load(src: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = src;
  try {
    await image.decode();
  } catch {
    throw new Error("The picture could not be read.");
  }
  return image;
}

/** The brightness of each pixel, from 0 to 255. */
const brightness = (data: Uint8ClampedArray, index: number) =>
  0.299 * data[index] + 0.587 * data[index + 1] + 0.114 * data[index + 2];

/** The brightness that best parts dark from light, by Otsu's way, over the pixels that show. */
function threshold(data: Uint8ClampedArray): number {
  const counts = new Array<number>(256).fill(0);
  let total = 0;
  for (let index = 0; index < data.length; index += 4) {
    if (data[index + 3] < 16) continue;
    counts[Math.round(brightness(data, index))] += 1;
    total += 1;
  }
  if (total === 0) return 128;
  const sum = counts.reduce((all, count, value) => all + count * value, 0);
  let [below, belowSum, best, bestSpread] = [0, 0, 128, -1];
  for (let value = 0; value < 256; value += 1) {
    below += counts[value];
    if (below === 0) continue;
    const above = total - below;
    if (above === 0) break;
    belowSum += counts[value] * value;
    const spread = below * above * (belowSum / below - (sum - belowSum) / above) ** 2;
    if (spread > bestSpread) [best, bestSpread] = [value, spread];
  }
  return best;
}

/** The pixels with a new look; their see-through parts stay. */
function withLook(pixels: ImageData, look: PictureLook) {
  const { data } = pixels;
  const line = look === "blackWhite" ? threshold(data) : 0;
  // Brighter and darker lift or lower the middle tones; black and white stay as they are.
  const power = look === "brighter" ? 0.75 : look === "darker" ? 1.35 : 1;
  const curve = new Uint8ClampedArray(256).map((_, value) =>
    look === "contrast" ? (value - 128) * 1.3 + 128 : 255 * (value / 255) ** power,
  );
  for (let index = 0; index < data.length; index += 4) {
    if (look === "grey" || look === "blackWhite") {
      const light = brightness(data, index);
      const value = look === "grey" ? light : light > line ? 255 : 0;
      data[index] = data[index + 1] = data[index + 2] = value;
    } else if (look === "clearWhite") {
      const least = Math.min(data[index], data[index + 1], data[index + 2]);
      if (least >= WHITE) data[index + 3] = 0;
      else if (least > NEAR_WHITE) {
        data[index + 3] = Math.round((data[index + 3] * (WHITE - least)) / (WHITE - NEAR_WHITE));
      }
    } else {
      data[index] = curve[data[index]];
      data[index + 1] = curve[data[index + 1]];
      data[index + 2] = curve[data[index + 2]];
    }
  }
}

/**
 * The picture after the change, as a data URL: a JPEG stays a JPEG unless parts of it become
 * see-through, anything else is a PNG.
 */
export async function editPicture(src: string, edit: PictureEdit): Promise<string> {
  const image = await load(src);
  const [width, height] = [image.naturalWidth, image.naturalHeight];
  if (!width || !height) throw new Error("The picture is empty.");
  let [left, top, wide, high] = [0, 0, width, height];
  if (edit.kind === "crop") {
    const [x0, y0, x1, y1] = edit.part;
    left = Math.max(0, Math.min(width - 1, Math.round(x0 * width)));
    top = Math.max(0, Math.min(height - 1, Math.round(y0 * height)));
    wide = Math.max(1, Math.min(width, Math.round(x1 * width)) - left);
    high = Math.max(1, Math.min(height, Math.round(y1 * height)) - top);
  }
  const turned = edit.kind === "turn";
  const canvas = document.createElement("canvas");
  canvas.width = turned ? high : wide;
  canvas.height = turned ? wide : high;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The picture could not be changed.");
  if (edit.kind === "turn") {
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate(((edit.clockwise ? 1 : -1) * Math.PI) / 2);
    context.translate(-width / 2, -height / 2);
  } else if (edit.kind === "flip") {
    const across = edit.way === "across";
    context.translate(across ? width : 0, across ? 0 : height);
    context.scale(across ? -1 : 1, across ? 1 : -1);
  }
  context.drawImage(image, left, top, wide, high, 0, 0, wide, high);
  if (edit.kind === "look") {
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    withLook(pixels, edit.look);
    context.putImageData(pixels, 0, 0);
  }
  const clears = edit.kind === "look" && edit.look === "clearWhite";
  return src.startsWith("data:image/jpeg") && !clears
    ? canvas.toDataURL("image/jpeg", 0.93)
    : canvas.toDataURL("image/png");
}

/** The box of a picture turned a quarter round its middle: as wide as it was high. */
export function turnedBox([x1, y1, x2, y2]: Box): Box {
  const [cx, cy] = [(x1 + x2) / 2, (y1 + y2) / 2];
  const [halfWide, halfHigh] = [(y2 - y1) / 2, (x2 - x1) / 2];
  return [cx - halfWide, cy - halfHigh, cx + halfWide, cy + halfHigh];
}

/** The picture with its pixels changed and its box fitted to them. */
export async function editedPicture(
  picture: ImageAnnotation,
  edit: PictureEdit,
  /** For a crop: the part kept, on the page. */
  kept?: Box,
): Promise<ImageAnnotation> {
  const src = await editPicture(picture.src, edit);
  const box = edit.kind === "turn" ? turnedBox(picture.box) : (kept ?? picture.box);
  return { ...picture, src, box };
}
