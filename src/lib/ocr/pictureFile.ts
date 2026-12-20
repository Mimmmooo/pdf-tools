import type { Pixels } from "../pageColors";

/**
 * A grey picture as a file the recognition engine reads (PGM). Made here and not by the browser:
 * when the browser fails to store a picture, the engine would wait for it for ever.
 */
export function greyPicture({ data, width, height }: Pixels): Uint8Array {
  const head = new TextEncoder().encode(`P5\n${width} ${height}\n255\n`);
  const file = new Uint8Array(head.length + width * height);
  file.set(head);
  for (let at = 0; at < width * height; at += 1) file[head.length + at] = data[at * 4];
  return file;
}
