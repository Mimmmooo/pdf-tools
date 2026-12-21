import { swapsSides } from "../convert/imagesToPdf";
import type { DecodedPicture } from "./simple";

/** Pixels stored as the camera or scanner saw them, turned upright (EXIF orientation 1 to 8). */
export function upright(picture: DecodedPicture, orientation: number): DecodedPicture {
  if (!(orientation >= 2 && orientation <= 8)) return picture;
  const { width, height } = picture;
  const [wide, high] = swapsSides(orientation) ? [height, width] : [width, height];
  const from = new Uint32Array(picture.data.buffer, picture.data.byteOffset, width * height);
  const to = new Uint32Array(width * height);
  for (let y = 0; y < high; y += 1) {
    for (let x = 0; x < wide; x += 1) {
      const [left, up] = [wide - 1 - x, high - 1 - y];
      const [column, row] = (
        [
          [left, y],
          [left, up],
          [x, up],
          [y, x],
          [y, left],
          [up, left],
          [up, x],
        ] as Array<[number, number]>
      )[orientation - 2];
      to[y * wide + x] = from[row * width + column];
    }
  }
  return { data: new Uint8ClampedArray(to.buffer), width: wide, height: high };
}
