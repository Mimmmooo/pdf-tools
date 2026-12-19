/** Picture formats that web views cannot write themselves, and what kind of picture a page is. */

/** The fields of ImageData that the encoders need: RGBA rows from the top. */
export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/**
 * Whether a page looks like a photo or a scan: its pixels have very many different colours. Text,
 * charts and drawings use few, even with the soft edges of letters.
 */
export function looksPhotographic({ data, width, height }: Pixels): boolean {
  const colors = new Set<number>();
  let uneven = 0;
  const total = width * height;
  for (let index = 0; index < total; index += 1) {
    const at = index * 4;
    // 5 bits a channel: noise within one shade does not count as a new colour.
    colors.add(((data[at] >> 3) << 10) | ((data[at + 1] >> 3) << 5) | (data[at + 2] >> 3));
    if (index % width === 0) continue;
    const step =
      Math.abs(data[at] - data[at - 4]) +
      Math.abs(data[at + 1] - data[at - 3]) +
      Math.abs(data[at + 2] - data[at - 2]);
    // Flat areas have no step at all; photos and scanned paper change a little everywhere.
    if (step > 0 && step < 60) uneven += 1;
  }
  return uneven > total * 0.3 || (colors.size > 1500 && uneven > total * 0.15);
}

/** A 24-bit BMP file. */
export function encodeBmp({ data, width, height }: Pixels, dpi: number): Uint8Array {
  const stride = (width * 3 + 3) & ~3;
  const bytes = new Uint8Array(54 + stride * height);
  const view = new DataView(bytes.buffer);
  const perMetre = Math.round(dpi / 0.0254);
  bytes.set([0x42, 0x4d]);
  view.setUint32(2, bytes.length, true);
  view.setUint32(10, 54, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true);
  view.setUint32(34, stride * height, true);
  view.setInt32(38, perMetre, true);
  view.setInt32(42, perMetre, true);
  for (let y = 0; y < height; y += 1) {
    // Rows go from the bottom up, colours blue first.
    let out = 54 + (height - 1 - y) * stride;
    for (let at = y * width * 4, end = at + width * 4; at < end; at += 4) {
      bytes[out++] = data[at + 2];
      bytes[out++] = data[at + 1];
      bytes[out++] = data[at];
    }
  }
  return bytes;
}

async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const { default: JSZip } = await import("jszip");
  // JSZip's own compressor, taken out of a one-file archive (web views lack a common one).
  const zip = await new JSZip()
    .file("i", bytes)
    .generateAsync({ type: "uint8array", compression: "DEFLATE" });
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  // The end record (22 bytes) points at the directory, which has the packed size.
  const directory = view.getUint32(zip.length - 22 + 16, true);
  const size = view.getUint32(directory + 20, true);
  const start = 30 + view.getUint16(26, true) + view.getUint16(28, true);
  return zip.subarray(start, start + size);
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let start = 0; start < bytes.length; start += 5552) {
    for (let index = start; index < Math.min(start + 5552, bytes.length); index += 1) {
      a += bytes[index];
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/** An RGB TIFF file with lossless (Deflate) compression. */
export async function encodeTiff(
  { data, width, height }: Pixels,
  dpi: number,
): Promise<Uint8Array> {
  const rows = new Uint8Array(width * height * 3);
  for (let y = 0, out = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        // Each pixel as the difference from the one before it (predictor 2): packs better.
        rows[out++] = data[at + channel] - (x > 0 ? data[at - 4 + channel] : 0);
      }
    }
  }
  const packed = await deflate(rows);
  const ENTRIES = 13;
  const extra = 8 + 2 + ENTRIES * 12 + 4;
  const picture = extra + 6 + 16;
  const length = picture + 2 + packed.length + 4;
  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  bytes.set([0x49, 0x49, 42, 0, 8, 0, 0, 0]);
  view.setUint16(8, ENTRIES, true);
  const SHORT = 3;
  const LONG = 4;
  const RATIONAL = 5;
  const fields: Array<[tag: number, type: number, count: number, value: number]> = [
    [256, LONG, 1, width],
    [257, LONG, 1, height],
    [258, SHORT, 3, extra],
    [259, SHORT, 1, 8], // Deflate
    [262, SHORT, 1, 2], // RGB
    [273, LONG, 1, picture],
    [277, SHORT, 1, 3],
    [278, LONG, 1, height],
    [279, LONG, 1, length - picture],
    [282, RATIONAL, 1, extra + 6],
    [283, RATIONAL, 1, extra + 14],
    [296, SHORT, 1, 2], // per inch
    [317, SHORT, 1, 2],
  ];
  fields.forEach(([tag, type, count, value], index) => {
    const at = 10 + index * 12;
    view.setUint16(at, tag, true);
    view.setUint16(at + 2, type, true);
    view.setUint32(at + 4, count, true);
    view.setUint32(at + 8, value, true);
  });
  for (let channel = 0; channel < 3; channel += 1) view.setUint16(extra + channel * 2, 8, true);
  for (const at of [extra + 6, extra + 14]) {
    view.setUint32(at, Math.round(dpi), true);
    view.setUint32(at + 4, 1, true);
  }
  // Deflate data in a TIFF has the zlib header and checksum around it.
  bytes.set([0x78, 0x9c], picture);
  bytes.set(packed, picture + 2);
  view.setUint32(length - 4, adler32(rows), false);
  return bytes;
}

/** The best 256 colours or fewer for a picture (median cut on 5-bit channels). */
function choosePalette({ data }: Pixels) {
  const counts = new Uint32Array(1 << 15);
  const keyAt = (at: number) =>
    ((data[at] >> 3) << 10) | ((data[at + 1] >> 3) << 5) | (data[at + 2] >> 3);
  // Exact sums, so plain white and black stay plain white and black.
  const sums = [0, 1, 2].map(() => new Float64Array(1 << 15));
  for (let at = 0; at < data.length; at += 4) {
    const key = keyAt(at);
    counts[key] += 1;
    for (let channel = 0; channel < 3; channel += 1) sums[channel][key] += data[at + channel];
  }
  const channelOf = (key: number, channel: number) => (key >> (10 - channel * 5)) & 31;
  const describe = (keys: number[]) => {
    let widest = 0;
    let spread = -1;
    for (let channel = 0; channel < 3; channel += 1) {
      let low = 31;
      let high = 0;
      for (const key of keys) {
        const value = channelOf(key, channel);
        if (value < low) low = value;
        if (value > high) high = value;
      }
      if (high - low > spread) {
        spread = high - low;
        widest = channel;
      }
    }
    const weight = keys.reduce((sum, key) => sum + counts[key], 0);
    return { keys, channel: widest, score: keys.length > 1 ? spread * Math.sqrt(weight) : -1 };
  };
  const used: number[] = [];
  counts.forEach((count, key) => {
    if (count > 0) used.push(key);
  });
  const boxes = [describe(used)];
  while (boxes.length < 256) {
    let best = 0;
    boxes.forEach((box, index) => {
      if (box.score > boxes[best].score) best = index;
    });
    const { keys, channel, score } = boxes[best];
    if (score < 0) break;
    keys.sort((a, b) => channelOf(a, channel) - channelOf(b, channel));
    const half = keys.reduce((sum, key) => sum + counts[key], 0) / 2;
    let cut = 0;
    for (let sum = 0; cut < keys.length - 1 && sum < half; cut += 1) sum += counts[keys[cut]];
    cut = Math.max(1, cut);
    boxes[best] = describe(keys.slice(0, cut));
    boxes.push(describe(keys.slice(cut)));
  }
  const colors = new Uint8Array(256 * 3);
  const indexOf = new Uint8Array(1 << 15);
  boxes.forEach(({ keys }, index) => {
    const weight = keys.reduce((sum, key) => sum + counts[key], 0);
    for (let channel = 0; channel < 3; channel += 1) {
      const sum = keys.reduce((total, key) => total + sums[channel][key], 0);
      colors[index * 3 + channel] = Math.round(sum / weight);
    }
    for (const key of keys) indexOf[key] = index;
  });
  return { colors, pixel: (at: number) => indexOf[keyAt(at)] };
}

/** A GIF file with the 256 colours that suit the picture best. */
export function encodeGif(pixels: Pixels): Uint8Array {
  const { data, width, height } = pixels;
  if (width > 0xffff || height > 0xffff) throw new Error("This page is too large for a GIF.");
  const { colors, pixel } = choosePalette(pixels);
  const chunks: Uint8Array[] = [];
  const header = new Uint8Array(13);
  header.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]); // "GIF89a"
  const size = [width & 255, width >> 8, height & 255, height >> 8];
  header.set(size, 6);
  header[10] = 0xf7; // 256 colours
  chunks.push(header, colors, new Uint8Array([0x2c, 0, 0, 0, 0, ...size, 0, 8]));

  // LZW, in blocks of up to 255 bytes.
  let block = new Uint8Array(256);
  let filled = 0;
  let buffer = 0;
  let bits = 0;
  const putByte = (byte: number) => {
    block[++filled] = byte;
    if (filled === 255) flush();
  };
  const flush = () => {
    if (filled === 0) return;
    block[0] = filled;
    chunks.push(block.subarray(0, filled + 1));
    block = new Uint8Array(256);
    filled = 0;
  };
  const CLEAR = 256;
  let codeSize = 9;
  let next = 258;
  const put = (code: number) => {
    buffer |= code << bits;
    bits += codeSize;
    while (bits >= 8) {
      putByte(buffer & 255);
      buffer >>>= 8;
      bits -= 8;
    }
  };
  // The code for "string `code` followed by `color`", or 0.
  const table = new Uint16Array(4096 * 256);
  put(CLEAR);
  let code = pixel(0);
  for (let at = 4; at < data.length; at += 4) {
    const color = pixel(at);
    const slot = code * 256 + color;
    if (table[slot]) {
      code = table[slot];
      continue;
    }
    put(code);
    code = color;
    if (next < 4096) {
      if (next === 1 << codeSize) codeSize += 1;
      table[slot] = next++;
    } else {
      put(CLEAR);
      table.fill(0);
      next = 258;
      codeSize = 9;
    }
  }
  put(code);
  if (next === 1 << codeSize && codeSize < 12) codeSize += 1;
  put(257); // end
  if (bits > 0) putByte(buffer & 255);
  flush();
  chunks.push(new Uint8Array([0, 0x3b]));

  const file = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    file.set(chunk, offset);
    offset += chunk.length;
  }
  return file;
}
