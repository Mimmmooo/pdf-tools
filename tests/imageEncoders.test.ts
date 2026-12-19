import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  encodeBmp,
  encodeGif,
  encodeTiff,
  looksPhotographic,
} from "../src/lib/convert/imageEncoders";
import type { Pixels } from "../src/lib/convert/imageEncoders";

function picture(
  width: number,
  height: number,
  color: (x: number, y: number) => [number, number, number],
): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) data.set([...color(x, y), 255], (y * width + x) * 4);
  }
  return { data, width, height };
}

/** Colours of the pixels of a one-picture GIF, to check the writer. */
function readGif(gif: Uint8Array): number[] {
  const palette = gif.subarray(13, 13 + 768);
  let at = 13 + 768 + 10;
  const minimum = gif[at++];
  const data: number[] = [];
  while (gif[at] > 0) {
    data.push(...gif.subarray(at + 1, at + 1 + gif[at]));
    at += gif[at] + 1;
  }
  const clear = 1 << minimum;
  let table: number[][] = [];
  let size = 0;
  const reset = () => {
    table = Array.from({ length: clear + 2 }, (_, index) => [index]);
    size = minimum + 1;
  };
  reset();
  const pixels: number[] = [];
  let previous: number[] | null = null;
  for (let bit = 0; ; ) {
    let code = 0;
    for (let index = 0; index < size; index += 1, bit += 1) {
      code |= ((data[bit >> 3] >> (bit & 7)) & 1) << index;
    }
    if (code === clear) {
      reset();
      previous = null;
      continue;
    }
    if (code === clear + 1) break;
    const entry: number[] = table[code] ?? [...(previous ?? []), (previous ?? [])[0]];
    pixels.push(...entry);
    if (previous && table.length < 4096) table.push([...previous, entry[0]]);
    if (table.length === 1 << size && size < 12) size += 1;
    previous = entry;
  }
  return pixels.flatMap((index) => [...palette.subarray(index * 3, index * 3 + 3)]);
}

const rgb = ({ data }: Pixels) => [...data].filter((_, index) => index % 4 !== 3);

describe("picture files", () => {
  const colors = picture(5, 3, (x, y) => [x * 50, y * 100, (x + y) % 2 ? 255 : 0]);

  it("writes BMP", () => {
    const bmp = encodeBmp(colors, 150);
    const view = new DataView(bmp.buffer);
    expect(String.fromCharCode(bmp[0], bmp[1])).toBe("BM");
    expect(view.getUint32(2, true)).toBe(bmp.length);
    expect([view.getInt32(18, true), view.getInt32(22, true)]).toEqual([5, 3]);
    // The last row comes first, colours blue first, rows padded to 16 bytes.
    expect([...bmp.subarray(54, 60)]).toEqual([0, 200, 0, 255, 200, 50]);
    expect(bmp.length).toBe(54 + 16 * 3);
  });

  it("writes TIFF without losing anything", async () => {
    const tiff = await encodeTiff(colors, 300);
    const view = new DataView(tiff.buffer);
    const fields = new Map<number, number>();
    for (let index = 0; index < view.getUint16(8, true); index += 1) {
      fields.set(view.getUint16(10 + index * 12, true), view.getUint32(18 + index * 12, true));
    }
    expect([fields.get(256), fields.get(257)]).toEqual([5, 3]);
    expect(view.getUint32(fields.get(282) ?? 0, true)).toBe(300);
    const start = fields.get(273) ?? 0;
    const rows = inflateSync(tiff.subarray(start, start + (fields.get(279) ?? 0)));
    for (let at = 0; at < rows.length; at += 1) {
      if (at % 15 >= 3) rows[at] += rows[at - 3];
    }
    expect([...rows]).toEqual(rgb(colors));
  });

  it("writes GIF, also when its table of codes fills up", () => {
    expect(readGif(encodeGif(colors))).toEqual(rgb(colors));
    let seed = 7;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) >> 16;
    const noise = picture(160, 120, () => {
      const level = (random() % 8) * 32;
      return [level, 255 - level, level];
    });
    expect(readGif(encodeGif(noise))).toEqual(rgb(noise));
  });

  it("tells photos from text and drawings", () => {
    const photo = picture(80, 80, (x, y) => [x * 3, y * 3, ((x * y) % 20) + 90]);
    const text = picture(80, 80, (x, y) =>
      x % 7 === 0 && y % 9 < 6 ? [20, 20, 20] : [255, 255, 255],
    );
    expect(looksPhotographic(photo)).toBe(true);
    expect(looksPhotographic(text)).toBe(false);
  });
});
