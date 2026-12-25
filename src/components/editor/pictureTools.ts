import type { Box, Point, ResizeHandle } from "../../lib/annotations";
import type { PictureLook } from "../../lib/pictures/editPicture";

/** What the ribbon asks of the selected picture. */
export type PictureAction =
  | "crop"
  | "keepCrop"
  | "cancelCrop"
  | "turnLeft"
  | "turnRight"
  | "flipAcross"
  | "flipUpDown"
  | "smaller"
  | "larger"
  | "read"
  | PictureLook;

/** One request from the ribbon; `seq` goes up with each, `page` is where the picture is. */
export interface PictureRequest {
  seq: number;
  page: number;
  action: PictureAction;
}

/** The picture that is selected, for the ribbon. */
export interface SelectedPicture {
  page: number;
  id: string;
  /** Its frame for cropping is shown. */
  cropping: boolean;
  /** Its text can be read now. */
  canRead: boolean;
  /** Its text or its pixels are being worked on. */
  busy: boolean;
}

/** The new looks, in the order the ribbon offers them. */
export const PICTURE_LOOKS: Array<{ look: PictureLook; label: string }> = [
  { look: "grey", label: "Greyscale" },
  { look: "blackWhite", label: "Black and white" },
  { look: "brighter", label: "Brighter" },
  { look: "darker", label: "Darker" },
  { look: "contrast", label: "More contrast" },
  { look: "clearWhite", label: "Make white see-through" },
];

/** A crop keeps at least this many points on each side, or half the picture when it is smaller. */
const LEAST_KEPT = 6;

const within = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/**
 * The part of a picture kept after a crop frame was dragged from `start` to `point`: by one of
 * its handles, or as a whole (no handle) within the picture.
 */
export function draggedCrop(
  picture: Box,
  from: Box,
  handle: ResizeHandle | null,
  start: Point,
  point: Point,
): Box {
  const [px1, py1, px2, py2] = picture;
  let [x1, y1, x2, y2] = from;
  if (!handle) {
    const dx = within(point[0] - start[0], px1 - x1, px2 - x2);
    const dy = within(point[1] - start[1], py1 - y1, py2 - y2);
    return [x1 + dx, y1 + dy, x2 + dx, y2 + dy];
  }
  if (typeof handle === "string") return from;
  const least = Math.min(LEAST_KEPT, (px2 - px1) / 2, (py2 - py1) / 2);
  if (handle.x < 0) x1 = within(point[0], px1, x2 - least);
  if (handle.x > 0) x2 = within(point[0], x1 + least, px2);
  if (handle.y < 0) y1 = within(point[1], py1, y2 - least);
  if (handle.y > 0) y2 = within(point[1], y1 + least, py2);
  return [x1, y1, x2, y2];
}

interface ViewBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * The kept part as shares of the picture's width and height from its top left, as it is seen:
 * a picture is drawn upright also on a turned page. Null when it keeps all of it.
 */
export function cropPart(picture: ViewBox, kept: ViewBox): [number, number, number, number] | null {
  if (picture.width <= 0 || picture.height <= 0) return null;
  const share = (value: number) => within(value, 0, 1);
  const part: [number, number, number, number] = [
    share((kept.left - picture.left) / picture.width),
    share((kept.top - picture.top) / picture.height),
    share((kept.left + kept.width - picture.left) / picture.width),
    share((kept.top + kept.height - picture.top) / picture.height),
  ];
  const all = part[0] < 0.002 && part[1] < 0.002 && part[2] > 0.998 && part[3] > 0.998;
  return all || part[2] <= part[0] || part[3] <= part[1] ? null : part;
}
