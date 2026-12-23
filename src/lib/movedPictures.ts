import type { Annotation, Box } from "./annotations";

/**
 * A picture of the page that was moved or removed and is not written into the page yet: where it
 * was, and where it is now (null when it was removed). The page still has its text where it was.
 */
export interface MovedPicture {
  page: number;
  from: Box;
  to: Box | null;
}

export function movedPictures(annotations: readonly Annotation[]): MovedPicture[] {
  return annotations.flatMap((item) =>
    item.kind === "image" && item.lifted && item.from && !item.note
      ? [{ page: item.page, from: item.from, to: item.src ? item.box : null }]
      : [],
  );
}

/**
 * Where a place on the page stands now that pictures moved: it goes along with the picture it
 * lies in, and is gone (null) with one that was removed. Elsewhere it stays where it is.
 */
export function movedPlace(box: Box, moved: readonly MovedPicture[]): Box | null {
  const [x, y] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
  for (const { from, to } of moved) {
    if (x < from[0] || x > from[2] || y < from[1] || y > from[3]) continue;
    if (!to) return null;
    const across = (to[2] - to[0]) / Math.max(1e-6, from[2] - from[0]);
    const up = (to[3] - to[1]) / Math.max(1e-6, from[3] - from[1]);
    return [
      to[0] + (box[0] - from[0]) * across,
      to[1] + (box[1] - from[1]) * up,
      to[0] + (box[2] - from[0]) * across,
      to[1] + (box[3] - from[1]) * up,
    ];
  }
  return box;
}
