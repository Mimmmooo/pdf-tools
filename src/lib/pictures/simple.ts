/** Pictures of old and simple formats, read here because no web view knows them. */

export interface DecodedPicture {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** More pixels than this are a broken file, or more than the memory holds. */
const MOST_PIXELS = 400_000_000;

export function emptyPicture(width: number, height: number): DecodedPicture {
  if (!(width > 0 && height > 0 && width * height <= MOST_PIXELS)) {
    throw new Error("This picture is broken or too large.");
  }
  return { data: new Uint8ClampedArray(width * height * 4), width, height };
}

/** Fills a picture from a function that gives the red, green, blue and opacity of a pixel. */
function painted(
  width: number,
  height: number,
  colorAt: (at: number) => [number, number, number, number?],
): DecodedPicture {
  const picture = emptyPicture(width, height);
  for (let at = 0; at < width * height; at += 1) {
    const [red, green, blue, alpha = 255] = colorAt(at);
    picture.data[at * 4] = red;
    picture.data[at * 4 + 1] = green;
    picture.data[at * 4 + 2] = blue;
    picture.data[at * 4 + 3] = alpha;
  }
  return picture;
}

const viewOf = ({ buffer, byteOffset, byteLength }: Uint8Array) =>
  new DataView(buffer, byteOffset, byteLength);

/** PBM, PGM, PPM and PAM: a header in plain text, then the pixels as text or bytes. */
function readPnm(bytes: Uint8Array): DecodedPicture {
  const type = bytes[1] - 48;
  let at = 2;
  const isSpace = (byte: number) => byte === 32 || (byte >= 9 && byte <= 13);
  const word = () => {
    for (; at < bytes.length; at += 1) {
      if (bytes[at] === 35) while (at < bytes.length && bytes[at] !== 10) at += 1;
      else if (!isSpace(bytes[at])) break;
    }
    const from = at;
    while (at < bytes.length && !isSpace(bytes[at])) at += 1;
    return String.fromCharCode(...bytes.subarray(from, at));
  };
  let [width, height, depth, most] = [0, 0, type === 3 || type === 6 ? 3 : 1, 1];
  if (type === 7) {
    for (let name = word(); name && name !== "ENDHDR"; name = word()) {
      const value = word();
      if (name === "WIDTH") width = Number(value);
      if (name === "HEIGHT") height = Number(value);
      if (name === "DEPTH") depth = Number(value);
      if (name === "MAXVAL") most = Number(value);
    }
  } else {
    [width, height] = [Number(word()), Number(word())];
    if (type !== 1 && type !== 4) most = Number(word());
  }
  if (type === 1) {
    // Bits as text, which may stand without spaces.
    const bits = bytes.subarray(at).filter((byte) => byte === 48 || byte === 49);
    return painted(width, height, (pixel) => {
      const shade = bits[pixel] === 49 ? 0 : 255;
      return [shade, shade, shade];
    });
  }
  let sample: (index: number) => number;
  if (type < 4) {
    const values = new TextDecoder().decode(bytes.subarray(at)).trim().split(/\s+/).map(Number);
    sample = (index) => values[index];
  } else {
    // One space ends the header.
    const from = at + 1;
    const row = Math.ceil(width / 8);
    if (type === 4) {
      return painted(width, height, (pixel) => {
        const [x, y] = [pixel % width, Math.floor(pixel / width)];
        const shade = (bytes[from + y * row + (x >> 3)] >> (7 - (x & 7))) & 1 ? 0 : 255;
        return [shade, shade, shade];
      });
    }
    sample =
      most > 255
        ? (index) => (bytes[from + index * 2] << 8) | bytes[from + index * 2 + 1]
        : (index) => bytes[from + index];
  }
  const shade = (index: number) => (sample(index) * 255) / most;
  return painted(width, height, (pixel) => {
    const first = pixel * depth;
    if (depth < 3) {
      const grey = shade(first);
      return [grey, grey, grey, depth === 2 ? shade(first + 1) : 255];
    }
    return [shade(first), shade(first + 1), shade(first + 2), depth === 4 ? shade(first + 3) : 255];
  });
}

function readQoi(bytes: Uint8Array): DecodedPicture {
  const view = viewOf(bytes);
  const picture = emptyPicture(view.getUint32(4), view.getUint32(8));
  const pixels = new Uint8Array(picture.data.buffer);
  const seen = new Uint8Array(64 * 4);
  let [red, green, blue, alpha, run, at] = [0, 0, 0, 255, 0, 14];
  for (let to = 0; to < pixels.length; to += 4) {
    if (run > 0) run -= 1;
    else {
      const byte = bytes[at];
      at += 1;
      if (byte === 0xfe || byte === 0xff) {
        [red, green, blue] = [bytes[at], bytes[at + 1], bytes[at + 2]];
        at += 3;
        if (byte === 0xff) {
          alpha = bytes[at];
          at += 1;
        }
      } else if (byte >> 6 === 0) {
        [red, green, blue, alpha] = seen.subarray(byte * 4, byte * 4 + 4);
      } else if (byte >> 6 === 1) {
        red = (red + ((byte >> 4) & 3) - 2) & 255;
        green = (green + ((byte >> 2) & 3) - 2) & 255;
        blue = (blue + (byte & 3) - 2) & 255;
      } else if (byte >> 6 === 2) {
        const [step, next] = [(byte & 63) - 32, bytes[at]];
        at += 1;
        red = (red + step - 8 + (next >> 4)) & 255;
        green = (green + step) & 255;
        blue = (blue + step - 8 + (next & 15)) & 255;
      } else run = byte & 63;
      const slot = ((red * 3 + green * 5 + blue * 7 + alpha * 11) % 64) * 4;
      seen.set([red, green, blue, alpha], slot);
    }
    pixels[to] = red;
    pixels[to + 1] = green;
    pixels[to + 2] = blue;
    pixels[to + 3] = alpha;
  }
  return picture;
}

/** Runs of equal bytes, as in PCX: the top two bits tell that a count comes first. */
function readPcx(bytes: Uint8Array): DecodedPicture {
  const view = viewOf(bytes);
  const [bits, planes, stride] = [bytes[3], bytes[65], view.getUint16(66, true)];
  const width = view.getUint16(8, true) - view.getUint16(4, true) + 1;
  const height = view.getUint16(10, true) - view.getUint16(6, true) + 1;
  emptyPicture(width, height);
  const plain = new Uint8Array(stride * planes * height);
  let at = 128;
  for (let to = 0; to < plain.length && at < bytes.length; at += 1) {
    const isRun = bytes[2] === 1 && bytes[at] >= 0xc0;
    const count = isRun ? bytes[at] & 63 : 1;
    if (isRun) at += 1;
    plain.fill(bytes[at], to, to + count);
    to += count;
  }
  // 256 colours stand at the end of the file, up to 16 in the header.
  const palette = bits === 8 ? bytes.subarray(bytes.length - 768) : bytes.subarray(16, 64);
  return painted(width, height, (pixel) => {
    const [x, row] = [pixel % width, Math.floor(pixel / width) * stride * planes];
    if (bits === 8 && planes >= 3) {
      return [plain[row + x], plain[row + stride + x], plain[row + stride * 2 + x]];
    }
    let value = 0;
    for (let plane = 0; plane < planes; plane += 1) {
      const byte = plain[row + plane * stride + ((x * bits) >> 3)];
      const part = (byte >> (8 - bits - ((x * bits) & 7))) & ((1 << bits) - 1);
      value |= part << (plane * bits);
    }
    if (bits === 1 && planes === 1) return value ? [255, 255, 255] : [0, 0, 0];
    return [palette[value * 3], palette[value * 3 + 1], palette[value * 3 + 2]];
  });
}

/** Whether a file without any sign may be a TGA picture: its header makes sense. */
function isTga(bytes: Uint8Array): boolean {
  const [hasMap, type, depth] = [bytes[1], bytes[2], bytes[16]];
  return (
    bytes.length > 18 &&
    hasMap <= 1 &&
    [1, 2, 3, 9, 10, 11].includes(type) &&
    [8, 15, 16, 24, 32].includes(depth) &&
    ((type & 7) === 1) === (hasMap === 1)
  );
}

function readTga(bytes: Uint8Array): DecodedPicture {
  const view = viewOf(bytes);
  const [type, width, height] = [bytes[2], view.getUint16(12, true), view.getUint16(14, true)];
  emptyPicture(width, height);
  const size = Math.ceil(bytes[16] / 8);
  const mapSize = Math.ceil(bytes[7] / 8);
  const map = 18 + bytes[0];
  let at = map + (bytes[1] ? view.getUint16(5, true) * mapSize : 0);
  let plain = bytes.subarray(at);
  if (type > 8) {
    plain = new Uint8Array(width * height * size);
    for (let to = 0; to < plain.length && at < bytes.length; ) {
      const count = (bytes[at] & 127) + 1;
      const isRun = bytes[at] > 127;
      at += 1;
      for (let index = 0; index < count; index += 1) {
        plain.set(bytes.subarray(at, at + size).subarray(0, plain.length - to), to);
        to += size;
        if (!isRun) at += size;
      }
      if (isRun) at += size;
    }
  }
  const hasAlpha = (bytes[17] & 15) > 0;
  const colorOf = (
    from: Uint8Array,
    first: number,
    wide: number,
  ): [number, number, number, number] => {
    if (wide === 1) return [from[first], from[first], from[first], 255];
    if (wide === 2) {
      const value = from[first] | (from[first + 1] << 8);
      const part = (shift: number) => (((value >> shift) & 31) * 255) / 31;
      return [part(10), part(5), part(0), 255];
    }
    return [
      from[first + 2],
      from[first + 1],
      from[first],
      wide === 4 && hasAlpha ? from[first + 3] : 255,
    ];
  };
  const [fromTop, fromRight] = [(bytes[17] & 32) !== 0, (bytes[17] & 16) !== 0];
  return painted(width, height, (pixel) => {
    const [x, y] = [pixel % width, Math.floor(pixel / width)];
    const first = ((fromTop ? y : height - 1 - y) * width + (fromRight ? width - 1 - x : x)) * size;
    if ((type & 7) !== 1) return colorOf(plain, first, size);
    const index =
      (size === 2 ? plain[first] | (plain[first + 1] << 8) : plain[first]) -
      view.getUint16(3, true);
    return colorOf(bytes, map + index * mapSize, mapSize);
  });
}

/** Runs of bytes as Apple packed them. */
function unpackBits(bytes: Uint8Array, from: number, to: number, out: Uint8Array, start: number) {
  let place = start;
  for (let at = from; at < to; ) {
    const count = (bytes[at] << 24) >> 24;
    at += 1;
    if (count >= 0) {
      out.set(bytes.subarray(at, at + count + 1).subarray(0, out.length - place), place);
      at += count + 1;
      place += count + 1;
    } else if (count > -128) {
      out.fill(bytes[at], place, place + 1 - count);
      at += 1;
      place += 1 - count;
    }
  }
}

/** Photoshop files keep the finished picture behind all layers. */
function readPsd(bytes: Uint8Array): DecodedPicture {
  const view = viewOf(bytes);
  const isLarge = view.getUint16(4) === 2;
  const [channels, height, width] = [view.getUint16(12), view.getUint32(14), view.getUint32(18)];
  const [depth, mode] = [view.getUint16(22), view.getUint16(24)];
  emptyPicture(width, height);
  const palette = bytes.subarray(30, 30 + view.getUint32(26));
  let at = 30 + view.getUint32(26);
  at += 4 + view.getUint32(at);
  // The part with the layers may be longer than 4 GB in large files.
  at += isLarge
    ? 8 + view.getUint32(at) * 2 ** 32 + view.getUint32(at + 4)
    : 4 + view.getUint32(at);
  const packing = view.getUint16(at);
  at += 2;
  const row = Math.ceil((width * depth) / 8);
  let plain = bytes.subarray(at);
  if (packing === 1) {
    plain = new Uint8Array(row * height * channels);
    const wide = isLarge ? 4 : 2;
    let from = at + channels * height * wide;
    for (let line = 0; line < channels * height; line += 1) {
      const length = isLarge ? view.getUint32(at + line * 4) : view.getUint16(at + line * 2);
      unpackBits(bytes, from, from + length, plain, line * row);
      from += length;
    }
  } else if (packing !== 0) throw new Error("This Photoshop file is packed in an unknown way.");
  const plane = row * height;
  const sample = (channel: number, pixel: number) => {
    const [x, y] = [pixel % width, Math.floor(pixel / width)];
    const first = channel * plane + y * row;
    if (depth === 1) return (plain[first + (x >> 3)] >> (7 - (x & 7))) & 1 ? 0 : 255;
    if (depth === 32) {
      const place = first + x * 4;
      const value = viewOf(plain).getFloat32(place);
      return 255 * Math.max(0, Math.min(1, value)) ** (1 / 2.2);
    }
    return plain[first + (x * depth) / 8];
  };
  if (![0, 1, 2, 3, 4, 8].includes(mode)) {
    throw new Error("Save this Photoshop file in RGB colours first.");
  }
  return painted(width, height, (pixel) => {
    if (mode === 2) {
      const index = sample(0, pixel);
      return [palette[index], palette[index + 256], palette[index + 512]];
    }
    const first = sample(0, pixel);
    if (mode < 3 || mode === 8) return [first, first, first];
    const [second, third] = [sample(1, pixel), sample(2, pixel)];
    if (mode === 3) return [first, second, third];
    // Printing inks, stored the other way round.
    const black = sample(3, pixel) / 255;
    return [first * black, second * black, third * black];
  });
}

/** A picture of one of the formats above; nothing when it is none of them. */
export function readSimple(bytes: Uint8Array): DecodedPicture | null {
  const start = String.fromCharCode(...bytes.subarray(0, 4));
  if (start === "8BPS") return readPsd(bytes);
  if (start === "qoif") return readQoi(bytes);
  if (/^P[1-7]\s/.test(start)) return readPnm(bytes);
  if (bytes[0] === 10 && bytes[1] <= 5 && bytes[2] <= 1) return readPcx(bytes);
  return isTga(bytes) ? readTga(bytes) : null;
}

/** Where the largest photo inside a camera's file begins: cameras add one that is ready to show. */
export function largestJpeg(bytes: Uint8Array): { from: number; area: number } | null {
  let best: { from: number; area: number } | null = null;
  for (let at = 0; at + 4 < bytes.length; at += 1) {
    if (bytes[at] !== 0xff || bytes[at + 1] !== 0xd8 || bytes[at + 2] !== 0xff) continue;
    for (let marker = at + 2; marker + 9 < bytes.length && bytes[marker] === 0xff; ) {
      const type = bytes[marker + 1];
      if (type === 0xda || type === 0xd9) break;
      // The sizes of the kinds of JPEG that can be shown; the sensor's own data is another kind.
      if (type >= 0xc0 && type <= 0xc2) {
        const height = (bytes[marker + 5] << 8) | bytes[marker + 6];
        const width = (bytes[marker + 7] << 8) | bytes[marker + 8];
        if (!best || width * height > best.area) best = { from: at, area: width * height };
        break;
      }
      marker += 2 + ((bytes[marker + 2] << 8) | bytes[marker + 3]);
    }
  }
  return best;
}
