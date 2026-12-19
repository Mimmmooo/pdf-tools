/** RGBA pixels as a canvas ImageData holds them. */
export interface Pixels {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

export interface SampledColors {
  /** The colour around the text (#rrggbb). */
  background: string;
  /** The colour of the text itself (#rrggbb). */
  text: string;
}

const hex = (value: number) =>
  Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, "0");
const toHex = ([r, g, b]: number[]) => `#${hex(r)}${hex(g)}${hex(b)}`;

/** Colours grouped by their top 5 bits per channel, keeping the sum to average them. */
class Buckets {
  private map = new Map<number, { count: number; sum: [number, number, number] }>();

  add(r: number, g: number, b: number) {
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const bucket = this.map.get(key);
    if (bucket) {
      bucket.count += 1;
      bucket.sum[0] += r;
      bucket.sum[1] += g;
      bucket.sum[2] += b;
    } else {
      this.map.set(key, { count: 1, sum: [r, g, b] });
    }
  }

  /** Average colour of the most common bucket, or undefined when empty. */
  mostCommon(): [number, number, number] | undefined {
    let best: { count: number; sum: [number, number, number] } | undefined;
    for (const bucket of this.map.values()) {
      if (!best || bucket.count > best.count) best = bucket;
    }
    return best && [best.sum[0] / best.count, best.sum[1] / best.count, best.sum[2] / best.count];
  }
}

/** The most common colour of an area (#rrggbb). */
export function mainColor({ data }: Pixels): string {
  const all = new Buckets();
  for (let index = 0; index + 3 < data.length; index += 4) {
    all.add(data[index], data[index + 1], data[index + 2]);
  }
  return toHex(all.mostCommon() ?? [255, 255, 255]);
}

const distance = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * Find the background and text colours of a small area of a rendered page: the background is
 * the most common colour along the area's edges, the text colour the most common colour inside
 * that clearly differs from it. Used so replaced text matches the page it sits on.
 */
export function sampleTextColors(pixels: Pixels): SampledColors {
  const { data, width, height } = pixels;
  const edges = new Buckets();
  const at = (x: number, y: number) => (y * width + x) * 4;
  const addEdge = (x: number, y: number) => {
    const index = at(x, y);
    if (data[index + 3] > 0) edges.add(data[index], data[index + 1], data[index + 2]);
  };
  for (let x = 0; x < width; x += 1) {
    addEdge(x, 0);
    addEdge(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    addEdge(0, y);
    addEdge(width - 1, y);
  }
  const background = edges.mostCommon() ?? [255, 255, 255];

  // Anti-aliased letter edges blend into the background, so only the pixels that differ from
  // it most are taken as the text colour (thin or small text would otherwise come out too light).
  let farthest = 0;
  for (let index = 0; index + 3 < data.length; index += 4) {
    if (data[index + 3] === 0) continue;
    farthest = Math.max(
      farthest,
      distance([data[index], data[index + 1], data[index + 2]], background),
    );
  }
  const threshold = Math.max(80, farthest * 0.6);
  const ink = new Buckets();
  for (let index = 0; index + 3 < data.length; index += 4) {
    if (data[index + 3] === 0) continue;
    const pixel = [data[index], data[index + 1], data[index + 2]];
    if (distance(pixel, background) >= threshold) ink.add(pixel[0], pixel[1], pixel[2]);
  }
  const lightBackground = background[0] * 0.299 + background[1] * 0.587 + background[2] * 0.114;
  const text = ink.mostCommon() ?? (lightBackground > 128 ? [0, 0, 0] : [255, 255, 255]);
  return { background: toHex(background), text: toHex(text) };
}

/** The pixel colours along the edge of an area, in order: top, bottom, left, right. */
function edgePixels({ data, width, height }: Pixels): number[][] {
  const pixels: number[][] = [];
  const add = (x: number, y: number) => {
    const index = (y * width + x) * 4;
    pixels.push([data[index], data[index + 1], data[index + 2]]);
  };
  for (let x = 0; x < width; x += 1) {
    add(x, 0);
    add(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    add(0, y);
    add(width - 1, y);
  }
  return pixels;
}

/**
 * Whether the area around some text is one plain colour. When it is not (a gradient or a
 * picture behind the text, common on slides), a flat cover box would show, so the cover is
 * painted from the surrounding pixels instead (see paintOutText).
 */
export function isPlainBackground(pixels: Pixels, background: string): boolean {
  const target = [1, 3, 5].map((start) => parseInt(background.slice(start, start + 2), 16));
  const edges = edgePixels(pixels);
  if (edges.length === 0) return true;
  const close = edges.filter((pixel) => distance(pixel, target) <= 18).length;
  return close / edges.length >= 0.9;
}

/** Median of each channel over a sliding window, to drop bits of letters touching an edge. */
function smoothRow(row: number[][], radius: number): number[][] {
  return row.map((_, index) => {
    const window = row.slice(Math.max(0, index - radius), index + radius + 1);
    return [0, 1, 2].map((channel) => {
      const values = window.map((pixel) => pixel[channel]).sort((a, b) => a - b);
      return values[values.length >> 1];
    });
  });
}

/**
 * The area with its text painted out: every column is blended from the pixels just above and
 * just below the text, so gradients and soft pictures continue under the new text. Returns RGBA
 * pixels the same size as the input.
 */
export function paintOutText(pixels: Pixels): Uint8ClampedArray {
  const { data, width, height } = pixels;
  const row = (y: number) =>
    Array.from({ length: width }, (_, x) => {
      const index = (y * width + x) * 4;
      return [data[index], data[index + 1], data[index + 2]];
    });
  const radius = Math.max(2, Math.round(height / 4));
  const top = smoothRow(row(0), radius);
  const bottom = smoothRow(row(height - 1), radius);
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const t = height > 1 ? y / (height - 1) : 0;
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        out[index + channel] = top[x][channel] * (1 - t) + bottom[x][channel] * t;
      }
      out[index + 3] = 255;
    }
  }
  return out;
}

/**
 * How many columns from the left of an area still carry the letters that end just before it:
 * columns with ink, until a gap of `maxGap` columns of plain background. Used to cover the
 * whole of a line whose letters reach past the width the PDF gives for it (Bangla vowel signs
 * and joined letters often do).
 */
export function inkReach(pixels: Pixels, background: string, maxGap: number): number {
  const { data, width, height } = pixels;
  const target = [1, 3, 5].map((start) => parseInt(background.slice(start, start + 2), 16));
  let reach = 0;
  let gap = 0;
  for (let x = 0; x < width; x++) {
    let ink = false;
    for (let y = 0; y < height && !ink; y++) {
      const index = (y * width + x) * 4;
      ink = distance([data[index], data[index + 1], data[index + 2]], target) > 60;
    }
    if (ink) {
      reach = x + 1;
      gap = 0;
    } else if (++gap > maxGap) {
      break;
    }
  }
  return reach;
}
