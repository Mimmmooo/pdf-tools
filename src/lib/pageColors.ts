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

  const ink = new Buckets();
  for (let index = 0; index + 3 < data.length; index += 4) {
    if (data[index + 3] === 0) continue;
    const pixel = [data[index], data[index + 1], data[index + 2]];
    if (distance(pixel, background) > 80) ink.add(pixel[0], pixel[1], pixel[2]);
  }
  const lightBackground = background[0] * 0.299 + background[1] * 0.587 + background[2] * 0.114;
  const text = ink.mostCommon() ?? (lightBackground > 128 ? [0, 0, 0] : [255, 255, 255]);
  return { background: toHex(background), text: toHex(text) };
}
