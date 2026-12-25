import { evenOut } from "../ocr/evenOut";

/**
 * A photo of a page made to look like a scan: the page is found and cut out of what is around
 * it, straightened when it was taken at an angle, and its shadows and uneven light are taken away.
 */

/** RGBA rows from the top. */
export interface ScanPixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** How the page looks afterwards: its own colours, greys, or black letters on white. */
export type ScanStyle = "color" | "gray" | "bw";

type Point = [number, number];
/** The corners of the page: top left, top right, bottom right, bottom left. */
export type Corners = [Point, Point, Point, Point];

/** The page is looked for in a picture this many pixels across, at most. */
const LOOK_SIZE = 400;
/** A page takes at least this share of the photo. */
const LEAST_PAGE = 0.2;
/** Nor nearly all of it: then the photo is the page already. */
const MOST_PAGE = 0.93;
/** Page and surface must differ this much in brightness, out of 255. */
const LEAST_CONTRAST = 35;
/** Paper is at least this bright, out of 255, even in the shade. */
const LIGHT_PAPER = 120;
/** The longest side of a straightened page, in pixels: an A4 page at 300 dpi. */
const MOST_SIDE = 3508;

/** The brightness of each pixel of the photo at a small size, and how much smaller it is. */
function smallGrays({ data, width, height }: ScanPixels) {
  const scale = Math.min(1, LOOK_SIZE / Math.max(width, height));
  const wide = Math.max(1, Math.round(width * scale));
  const high = Math.max(1, Math.round(height * scale));
  const sums = new Float64Array(wide * high);
  const counts = new Uint32Array(wide * high);
  for (let y = 0; y < height; y += 1) {
    const row = Math.min(high - 1, Math.floor((y * high) / height)) * wide;
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      const cell = row + Math.min(wide - 1, Math.floor((x * wide) / width));
      sums[cell] += data[at] * 0.299 + data[at + 1] * 0.587 + data[at + 2] * 0.114;
      counts[cell] += 1;
    }
  }
  let grays = new Float32Array(wide * high);
  for (let cell = 0; cell < grays.length; cell += 1) grays[cell] = sums[cell] / counts[cell];
  // Softened twice, so that letters and paper grain do not break the page into pieces.
  for (let pass = 0; pass < 2; pass += 1) {
    const soft = new Float32Array(grays.length);
    for (let y = 0; y < high; y += 1) {
      for (let x = 0; x < wide; x += 1) {
        let sum = 0;
        let count = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const [nx, ny] = [x + dx, y + dy];
            if (nx < 0 || ny < 0 || nx >= wide || ny >= high) continue;
            sum += grays[ny * wide + nx];
            count += 1;
          }
        }
        soft[y * wide + x] = sum / count;
      }
    }
    grays = soft;
  }
  return { grays, wide, high, scale: wide / width };
}

/** The brightness that best splits the pixels into two groups, and how far apart they are. */
function split(grays: Float32Array) {
  const counts = new Float64Array(256);
  for (const gray of grays) counts[Math.min(255, Math.max(0, Math.round(gray)))] += 1;
  const total = grays.length;
  let all = 0;
  for (let level = 0; level < 256; level += 1) all += level * counts[level];
  let [below, belowSum, best, at] = [0, 0, -1, 128];
  for (let level = 0; level < 256; level += 1) {
    below += counts[level];
    belowSum += level * counts[level];
    const above = total - below;
    if (below === 0 || above === 0) continue;
    const between = below * above * (belowSum / below - (all - belowSum) / above) ** 2;
    if (between > best) [best, at] = [between, level];
  }
  let [darkSum, darkCount, lightSum, lightCount] = [0, 0, 0, 0];
  for (let level = 0; level < 256; level += 1) {
    if (level <= at)
      [darkSum, darkCount] = [darkSum + level * counts[level], darkCount + counts[level]];
    else [lightSum, lightCount] = [lightSum + level * counts[level], lightCount + counts[level]];
  }
  const gap = lightCount && darkCount ? lightSum / lightCount - darkSum / darkCount : 0;
  return { level: at, gap };
}

/** The largest connected group of marked pixels, and which sides of the picture it touches. */
function largestPart(marked: Uint8Array, wide: number, high: number) {
  const seen = new Uint8Array(marked.length);
  let best: number[] = [];
  let bestSides = 0;
  const stack: number[] = [];
  for (let start = 0; start < marked.length; start += 1) {
    if (!marked[start] || seen[start]) continue;
    const part: number[] = [];
    let sides = 0;
    seen[start] = 1;
    stack.push(start);
    while (stack.length > 0) {
      const at = stack.pop()!;
      part.push(at);
      const [x, y] = [at % wide, Math.floor(at / wide)];
      if (x === 0) sides |= 1;
      if (y === 0) sides |= 2;
      if (x === wide - 1) sides |= 4;
      if (y === high - 1) sides |= 8;
      for (const next of [
        x > 0 ? at - 1 : -1,
        x < wide - 1 ? at + 1 : -1,
        y > 0 ? at - wide : -1,
        y < high - 1 ? at + wide : -1,
      ]) {
        if (next >= 0 && marked[next] && !seen[next]) {
          seen[next] = 1;
          stack.push(next);
        }
      }
    }
    if (part.length > best.length) [best, bestSides] = [part, sides];
  }
  return { part: best, sides: bestSides };
}

const cross = (o: Point, a: Point, b: Point) =>
  (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** The smallest convex shape around the points. */
function hullOf(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (sorted.length < 3) return sorted;
  const lower: Point[] = [];
  for (const point of sorted) {
    while (lower.length >= 2 && cross(lower.at(-2)!, lower.at(-1)!, point) <= 0) lower.pop();
    lower.push(point);
  }
  const upper: Point[] = [];
  for (const point of sorted.reverse()) {
    while (upper.length >= 2 && cross(upper.at(-2)!, upper.at(-1)!, point) <= 0) upper.pop();
    upper.push(point);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

const areaOf = (points: Point[]) =>
  Math.abs(
    points.reduce((sum, [x, y], index) => {
      const [nx, ny] = points[(index + 1) % points.length];
      return sum + x * ny - nx * y;
    }, 0),
  ) / 2;

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** The four corners of the largest four-sided shape in a convex outline, in order. */
function cornersOf(outline: Point[]): Corners | null {
  // Points that hardly bend the outline are left out, and a long outline is thinned.
  let hull = outline.filter((point, index) => {
    const before = outline[(index + outline.length - 1) % outline.length];
    const after = outline[(index + 1) % outline.length];
    const length = distance(before, after) || 1;
    return Math.abs(cross(before, after, point)) / length > 0.5;
  });
  if (hull.length > 64) {
    const step = hull.length / 64;
    hull = Array.from({ length: 64 }, (_, index) => hull[Math.floor(index * step)]);
  }
  const count = hull.length;
  if (count < 4) return null;
  // Every pair of points as one diagonal, with the point farthest from it on each side: the
  // largest such shape. A page seen at a slant can have a side longer than its diagonals, so the
  // two points farthest apart need not be opposite corners.
  const triangle = (a: Point, b: Point, c: Point) => Math.abs(cross(a, b, c)) / 2;
  let best: Point[] | null = null;
  let largest = 0;
  for (let i = 0; i < count; i += 1) {
    for (let k = i + 2; k < count; k += 1) {
      let [j, one] = [-1, 0];
      for (let at = i + 1; at < k; at += 1) {
        const area = triangle(hull[i], hull[at], hull[k]);
        if (area > one) [j, one] = [at, area];
      }
      let [l, other] = [-1, 0];
      for (let at = k + 1; at < count + i; at += 1) {
        const area = triangle(hull[i], hull[at % count], hull[k]);
        if (area > other) [l, other] = [at % count, area];
      }
      if (j >= 0 && l >= 0 && one + other > largest) {
        largest = one + other;
        best = [hull[i], hull[j], hull[k], hull[l]];
      }
    }
  }
  if (!best) return null;
  // Top left first, the others clockwise.
  const points = best;
  const middle: Point = [
    points.reduce((sum, [x]) => sum + x, 0) / 4,
    points.reduce((sum, [, y]) => sum + y, 0) / 4,
  ];
  points.sort(
    (a, b) =>
      Math.atan2(a[1] - middle[1], a[0] - middle[0]) -
      Math.atan2(b[1] - middle[1], b[0] - middle[0]),
  );
  const start = points.reduce(
    (best, point, index) =>
      point[0] + point[1] < points[best][0] + points[best][1] ? index : best,
    0,
  );
  const ordered = [0, 1, 2, 3].map((step) => points[(start + step) % 4]);
  return ordered as Corners;
}

/**
 * Where the page lies in a photo: its corners in pixels, or null when no page stands out from
 * what it lies on, or when it fills the photo already.
 */
export function findPage(pixels: ScanPixels): Corners | null {
  const { grays, wide, high, scale } = smallGrays(pixels);
  const { level, gap } = split(grays);
  if (gap < LEAST_CONTRAST) return null;
  const frame = wide * high;
  // Paper is mostly lighter than the desk; a dark page on a light table is tried too.
  for (const light of [true, false]) {
    const marked = new Uint8Array(frame);
    for (let at = 0; at < frame; at += 1) marked[at] = grays[at] > level === light ? 1 : 0;
    const { part, sides } = largestPart(marked, wide, high);
    // What touches every side of the photo is what the page lies on.
    if (part.length < frame * LEAST_PAGE || sides === 15) continue;
    // Paper is light: a page lighter than its surface is fairly bright, and a darker page lies on
    // a bright table. Bands of colour in a photo of something else are no page.
    let inside = 0;
    for (const at of part) inside += grays[at];
    let total = 0;
    for (const gray of grays) total += gray;
    const own = inside / part.length;
    const around = (total - inside) / Math.max(1, frame - part.length);
    if (light ? own < LIGHT_PAPER : around < LIGHT_PAPER + 40) continue;
    // Its outline: the first and last pixel of each of its rows.
    const ends = new Map<number, [number, number]>();
    for (const at of part) {
      const [x, y] = [at % wide, Math.floor(at / wide)];
      const row = ends.get(y);
      if (!row) ends.set(y, [x, x]);
      else ends.set(y, [Math.min(row[0], x), Math.max(row[1], x + 1)]);
    }
    const outline: Point[] = [];
    // How much it covers with the letters on it: each row from its first pixel to its last.
    let covered = 0;
    for (const [y, [from, to]] of ends) {
      outline.push([from, y], [to, y], [from, y + 1], [to, y + 1]);
      covered += to - from;
    }
    const hull = hullOf(outline);
    const corners = cornersOf(hull);
    if (!corners) continue;
    const area = areaOf(corners);
    // A page has four straight sides: the shape fills nearly all of its outline.
    if (area < frame * LEAST_PAGE || area > frame * MOST_PAGE) continue;
    if (area < areaOf(hull) * 0.9 || covered < area * 0.85) continue;
    return corners.map(([x, y]) => [x / scale, y / scale]) as Corners;
  }
  return null;
}

/**
 * Where a point of the straight page, from 0 to 1 across and down, is in the photo: the
 * perspective that takes a square to the four corners.
 */
function perspective([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]: Corners) {
  const [dx1, dx2, dx3] = [x1 - x2, x3 - x2, x0 - x1 + x2 - x3];
  const [dy1, dy2, dy3] = [y1 - y2, y3 - y2, y0 - y1 + y2 - y3];
  const below = dx1 * dy2 - dx2 * dy1;
  const g = below === 0 ? 0 : (dx3 * dy2 - dx2 * dy3) / below;
  const h = below === 0 ? 0 : (dx1 * dy3 - dx3 * dy1) / below;
  const [a, b, c] = [x1 - x0 + g * x1, x3 - x0 + h * x3, x0];
  const [d, e, f] = [y1 - y0 + g * y1, y3 - y0 + h * y3, y0];
  return (u: number, v: number): Point => {
    const w = g * u + h * v + 1;
    return [(a * u + b * v + c) / w, (d * u + e * v + f) / w];
  };
}

type Vector = [number, number, number];
const times = (a: Vector, b: Vector): Vector => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * How much wider than high the page really is, worked out from how the camera saw its corners
 * (as for photos of whiteboards): a page photographed at a slant looks shorter than it is. Null
 * when the corners cannot tell.
 */
export function pageShape(corners: Corners, width: number, height: number): number | null {
  const [u0, v0] = [width / 2, height / 2];
  const [m1, m2, m4, m3] = corners.map(([x, y]): Vector => [x, y, 1]);
  const k2 = dot(times(m1, m4), m3) / dot(times(m2, m4), m3);
  const k3 = dot(times(m1, m4), m2) / dot(times(m3, m4), m2);
  if (!Number.isFinite(k2) || !Number.isFinite(k3)) return null;
  const n2: Vector = [k2 * m2[0] - m1[0], k2 * m2[1] - m1[1], k2 - 1];
  const n3: Vector = [k3 * m3[0] - m1[0], k3 * m3[1] - m1[1], k3 - 1];
  const flat = Math.abs(n2[2]) < 1e-6 || Math.abs(n3[2]) < 1e-6;
  const focal2 = flat
    ? -1
    : -(
        n2[0] * n3[0] -
        (n2[0] * n3[2] + n2[2] * n3[0]) * u0 +
        n2[2] * n3[2] * u0 * u0 +
        (n2[1] * n3[1] - (n2[1] * n3[2] + n2[2] * n3[1]) * v0 + n2[2] * n3[2] * v0 * v0)
      ) /
      (n2[2] * n3[2]);
  // Seen nearly straight on, or a camera that cannot be: the sides as they are.
  if (!(focal2 > 0)) {
    const shape = Math.hypot(n2[0], n2[1]) / Math.hypot(n3[0], n3[1]);
    return Number.isFinite(shape) && shape > 0 ? shape : null;
  }
  const length = ([x, y, z]: Vector) => {
    const [a, b] = [x - u0 * z, y - v0 * z];
    return (a * a + b * b) / focal2 + z * z;
  };
  const shape = Math.sqrt(length(n2) / length(n3));
  return Number.isFinite(shape) && shape > 0 ? shape : null;
}

/** The corners a little inside the page, so that no edge of the desk is left along its sides. */
function inset(corners: Corners, by: number): Corners {
  const middle: Point = [
    corners.reduce((sum, [x]) => sum + x, 0) / 4,
    corners.reduce((sum, [, y]) => sum + y, 0) / 4,
  ];
  return corners.map(([x, y]) => {
    const length = Math.hypot(x - middle[0], y - middle[1]) || 1;
    return [x + ((middle[0] - x) / length) * by, y + ((middle[1] - y) / length) * by];
  }) as Corners;
}

/** The page cut out of the photo and made straight, as large as it is in the photo. */
export function straighten(pixels: ScanPixels, found: Corners): ScanPixels {
  const corners = inset(found, Math.max(2, Math.max(pixels.width, pixels.height) / 250));
  const [topLeft, topRight, bottomRight, bottomLeft] = corners;
  let wide = Math.max(distance(topLeft, topRight), distance(bottomLeft, bottomRight));
  let high = Math.max(distance(topLeft, bottomLeft), distance(topRight, bottomRight));
  // The page as long as it really is: the longer of its sides as seen, the other from its shape.
  const shape = pageShape(corners, pixels.width, pixels.height);
  if (shape && shape > 0.2 && shape < 5) {
    if (wide / high > shape) high = wide / shape;
    else wide = high * shape;
  }
  const shrink = Math.min(1, MOST_SIDE / Math.max(wide, high));
  wide = Math.max(1, Math.round(wide * shrink));
  high = Math.max(1, Math.round(high * shrink));
  const place = perspective(corners);
  const { data, width, height } = pixels;
  const out = new Uint8ClampedArray(wide * high * 4);
  for (let y = 0; y < high; y += 1) {
    for (let x = 0; x < wide; x += 1) {
      const [sx, sy] = place((x + 0.5) / wide, (y + 0.5) / high);
      // Between the four pixels around the point.
      const fx = Math.min(width - 1, Math.max(0, sx - 0.5));
      const fy = Math.min(height - 1, Math.max(0, sy - 0.5));
      const [left, top] = [Math.floor(fx), Math.floor(fy)];
      const [right, bottom] = [Math.min(width - 1, left + 1), Math.min(height - 1, top + 1)];
      const [u, v] = [fx - left, fy - top];
      const to = (y * wide + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        const of = (px: number, py: number) => data[(py * width + px) * 4 + channel];
        out[to + channel] =
          (of(left, top) * (1 - u) + of(right, top) * u) * (1 - v) +
          (of(left, bottom) * (1 - u) + of(right, bottom) * u) * v;
      }
      out[to + 3] = 255;
    }
  }
  return { data: out, width: wide, height: high };
}

/**
 * The colour of the paper at every place, from the lightest pixels of squares across the page:
 * letters are darker than the paper around them, and shadows change only slowly.
 */
function paperColors({ data, width, height }: ScanPixels) {
  const side = Math.max(8, Math.round(Math.min(width, height) / 40));
  const columns = Math.ceil(width / side);
  const rows = Math.ceil(height / side);
  const lightest = new Float32Array(columns * rows * 3);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      // The 95th brightest of the square's pixels: a speck of glare does not count.
      const values: number[] = [];
      const ats: number[] = [];
      for (let y = row * side; y < Math.min(height, (row + 1) * side); y += 2) {
        for (let x = column * side; x < Math.min(width, (column + 1) * side); x += 2) {
          const at = (y * width + x) * 4;
          values.push(data[at] * 0.299 + data[at + 1] * 0.587 + data[at + 2] * 0.114);
          ats.push(at);
        }
      }
      const order = values.map((_, index) => index).sort((a, b) => values[a] - values[b]);
      const pick = ats[order[Math.floor((order.length - 1) * 0.95)]];
      for (let channel = 0; channel < 3; channel += 1) {
        lightest[(row * columns + column) * 3 + channel] = data[pick + channel];
      }
    }
  }
  // A square full of a picture or a large dark letter takes the paper of the squares around it.
  const grown = new Float32Array(lightest.length);
  const brightness = (cell: number) =>
    lightest[cell * 3] * 0.299 + lightest[cell * 3 + 1] * 0.587 + lightest[cell * 3 + 2] * 0.114;
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      let best = row * columns + column;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const [r, c] = [row + dy, column + dx];
          if (r < 0 || c < 0 || r >= rows || c >= columns) continue;
          if (brightness(r * columns + c) > brightness(best)) best = r * columns + c;
        }
      }
      for (let channel = 0; channel < 3; channel += 1) {
        grown[(row * columns + column) * 3 + channel] = lightest[best * 3 + channel];
      }
    }
  }
  // Softened, so that the paper changes smoothly from square to square.
  let soft = grown;
  for (let pass = 0; pass < 2; pass += 1) {
    const next = new Float32Array(soft.length);
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        for (let channel = 0; channel < 3; channel += 1) {
          let [sum, count] = [0, 0];
          for (let dy = -1; dy <= 1; dy += 1) {
            for (let dx = -1; dx <= 1; dx += 1) {
              const [r, c] = [row + dy, column + dx];
              if (r < 0 || c < 0 || r >= rows || c >= columns) continue;
              sum += soft[(r * columns + c) * 3 + channel];
              count += 1;
            }
          }
          next[(row * columns + column) * 3 + channel] = sum / count;
        }
      }
    }
    soft = next;
  }
  /** The paper's colour at a pixel, between the middles of the four squares around it. */
  return (x: number, y: number, channel: number) => {
    const fx = Math.min(columns - 1, Math.max(0, (x + 0.5) / side - 0.5));
    const fy = Math.min(rows - 1, Math.max(0, (y + 0.5) / side - 0.5));
    const [left, top] = [Math.floor(fx), Math.floor(fy)];
    const [right, bottom] = [Math.min(columns - 1, left + 1), Math.min(rows - 1, top + 1)];
    const [u, v] = [fx - left, fy - top];
    const of = (r: number, c: number) => soft[(r * columns + c) * 3 + channel];
    return (
      (of(top, left) * (1 - u) + of(top, right) * u) * (1 - v) +
      (of(bottom, left) * (1 - u) + of(bottom, right) * u) * v
    );
  };
}

/** The page with even, white paper: its colours kept, shadows and coloured light taken away. */
function evenColors(pixels: ScanPixels): ScanPixels {
  const { data, width, height } = pixels;
  const paper = paperColors(pixels);
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        const behind = Math.max(1, paper(x, y, channel));
        const value = Math.min(1, data[at + channel] / behind);
        // A little more contrast: the paper white, the ink as dark as it was.
        out[at + channel] = 255 * Math.max(0, 1 - (1 - value) * 1.15);
      }
      out[at + 3] = 255;
    }
  }
  return { data: out, width, height };
}

/** The page in the chosen style, with its shadows and uneven light taken away. */
export function cleanUp(pixels: ScanPixels, style: ScanStyle): ScanPixels {
  if (style === "color") return evenColors(pixels);
  // Greys and black and white use the way pictures are made ready to be read: letters on white,
  // however the light fell.
  const copy = {
    data: new Uint8ClampedArray(pixels.data),
    width: pixels.width,
    height: pixels.height,
  };
  evenOut(copy);
  if (style === "bw") {
    const { data } = copy;
    for (let at = 0; at < data.length; at += 4) {
      // Soft edges a pixel wide, so that letters stay smooth.
      const value = Math.max(0, Math.min(255, (data[at] - 150) * 6 + 128));
      data[at] = data[at + 1] = data[at + 2] = value;
      data[at + 3] = 255;
    }
  }
  return copy;
}

/** A photo of a page as a scan: cut out, straightened and evened out. */
export function scanPhoto(pixels: ScanPixels, style: ScanStyle): ScanPixels {
  const corners = findPage(pixels);
  return cleanUp(corners ? straighten(pixels, corners) : pixels, style);
}
