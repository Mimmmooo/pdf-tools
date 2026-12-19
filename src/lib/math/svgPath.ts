/** Turns an SVG drawing of a formula into one plain outline. */

export type Matrix = [number, number, number, number, number, number];

export const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/** The matrix of an SVG transform attribute (translate, scale, matrix and rotate). */
export function parseTransform(text: string | undefined): Matrix {
  let result: Matrix = [1, 0, 0, 1, 0, 0];
  for (const [, name, list] of (text ?? "").matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const v = list
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    if (name === "translate") result = multiply(result, [1, 0, 0, 1, v[0], v[1] ?? 0]);
    else if (name === "scale") result = multiply(result, [v[0], 0, 0, v[1] ?? v[0], 0, 0]);
    else if (name === "matrix") result = multiply(result, v as Matrix);
    else if (name === "rotate") {
      const angle = (v[0] * Math.PI) / 180;
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      const [cx, cy] = [v[1] ?? 0, v[2] ?? 0];
      result = multiply(result, [1, 0, 0, 1, cx, cy]);
      result = multiply(result, [cos, sin, -sin, cos, 0, 0]);
      result = multiply(result, [1, 0, 0, 1, -cx, -cy]);
    }
  }
  return result;
}

const round = (value: number) => String(Math.round(value * 100) / 100);

/** SVG path data with a matrix applied, using only absolute M, L, C and Z. */
export function flattenPath(data: string, matrix: Matrix): string {
  const tokens = data.match(/[a-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
  let at = 0;
  let command = "";
  let [x, y, startX, startY] = [0, 0, 0, 0];
  /** The last control point, for the smooth commands S and T. */
  let control: [number, number] | null = null;
  let out = "";
  const number = () => Number(tokens[at++]);
  const point = (px: number, py: number) =>
    `${round(matrix[0] * px + matrix[2] * py + matrix[4])} ${round(matrix[1] * px + matrix[3] * py + matrix[5])}`;
  const curve = (ax: number, ay: number, bx: number, by: number, ex: number, ey: number) => {
    out += `C${point(ax, ay)} ${point(bx, by)} ${point(ex, ey)}`;
    [x, y] = [ex, ey];
  };
  while (at < tokens.length) {
    if (/[a-z]/i.test(tokens[at])) command = tokens[at++];
    const upper = command.toUpperCase();
    const [ox, oy] = command === upper ? [0, 0] : [x, y];
    if (upper === "Z") {
      out += "Z";
      [x, y] = [startX, startY];
      control = null;
      command = "";
      if (at < tokens.length && !/[a-z]/i.test(tokens[at])) break;
      continue;
    }
    if (upper === "M" || upper === "L") {
      [x, y] = [ox + number(), oy + number()];
      out += `${upper}${point(x, y)}`;
      if (upper === "M") {
        [startX, startY] = [x, y];
        command = command === "M" ? "L" : "l";
      }
      control = null;
    } else if (upper === "H" || upper === "V") {
      if (upper === "H") x = ox + number();
      else y = oy + number();
      out += `L${point(x, y)}`;
      control = null;
    } else if (upper === "Q" || upper === "T") {
      const mirrored: [number, number] = control
        ? [2 * x - control[0], 2 * y - control[1]]
        : [x, y];
      const [qx, qy]: [number, number] = upper === "Q" ? [ox + number(), oy + number()] : mirrored;
      const [ex, ey] = [ox + number(), oy + number()];
      const [sx, sy] = [x, y];
      curve(
        sx + ((qx - sx) * 2) / 3,
        sy + ((qy - sy) * 2) / 3,
        ex + ((qx - ex) * 2) / 3,
        ey + ((qy - ey) * 2) / 3,
        ex,
        ey,
      );
      control = [qx, qy];
    } else if (upper === "C" || upper === "S") {
      const mirrored: [number, number] = control
        ? [2 * x - control[0], 2 * y - control[1]]
        : [x, y];
      const [ax, ay]: [number, number] = upper === "C" ? [ox + number(), oy + number()] : mirrored;
      const [bx, by] = [ox + number(), oy + number()];
      const [ex, ey] = [ox + number(), oy + number()];
      curve(ax, ay, bx, by, ex, ey);
      control = [bx, by];
    } else {
      throw new Error(`Unsupported path command ${command || tokens[at]}.`);
    }
  }
  return out;
}

/** A closed rectangle with a matrix applied. */
export const rectPath = (x: number, y: number, width: number, height: number, matrix: Matrix) =>
  flattenPath(`M${x} ${y}h${width}v${height}h${-width}z`, matrix);
