/** A piece of text as lines run: `left` to `right` along them, `top` to `bottom` across them. */
export interface TextPlace {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** A step to another line counts this many times as much as the same step along the line. */
const ACROSS = 4;
/** This far from a line, in line heights, a point still belongs to it and not to the one beside. */
const NEAR = 0.6;

/**
 * The piece of text that a point belongs to, as a reader would see it: the one under it, else the
 * line it is just above or below, else the nearest one on the same height, else the nearest.
 * Gives -1 when there is no text.
 */
export function nearestText(places: readonly TextPlace[], x: number, y: number): number {
  let best = -1;
  let least = Infinity;
  places.forEach(({ left, right, top, bottom }, index) => {
    const along = Math.max(left - x, 0, x - right);
    const across = Math.max(top - y, 0, y - bottom);
    const height = Math.max(1, bottom - top);
    let distance: number;
    if (along === 0 && across === 0) {
      // Where lines overlap, the one whose middle is nearest.
      distance = Math.abs(y - (top + bottom) / 2) / height - 10;
    } else if (along <= height * NEAR && across <= height * NEAR) {
      distance = Math.hypot(along, across * ACROSS);
    } else if (across === 0) {
      distance = 1e3 + along;
    } else {
      distance = 1e6 + Math.hypot(along, across * ACROSS);
    }
    if (distance < least) {
      least = distance;
      best = index;
    }
  });
  return best;
}

/** Whether a point is in the empty space above or below a line, and not at the line itself. */
export const isApart = ({ top, bottom }: TextPlace, y: number): boolean =>
  Math.max(top - y, y - bottom) > Math.max(1, bottom - top) * NEAR;

/** Whether a line is on the side of `y` where `to` is. */
export const isTowards = ({ top, bottom }: TextPlace, y: number, to: number): boolean =>
  to >= y ? bottom > y : top < y;

/** A point or box on the screen, for lines that are turned by `angle` degrees clockwise. */
export function alongLines(angle: number, x: number, y: number): [along: number, across: number] {
  switch (((Math.round(angle / 90) % 4) + 4) % 4) {
    case 1:
      return [y, -x];
    case 2:
      return [-x, -y];
    case 3:
      return [-y, x];
    default:
      return [x, y];
  }
}

export function placeOf(
  box: { left: number; right: number; top: number; bottom: number },
  angle: number,
): TextPlace {
  const [x1, y1] = alongLines(angle, box.left, box.top);
  const [x2, y2] = alongLines(angle, box.right, box.bottom);
  return {
    left: Math.min(x1, x2),
    right: Math.max(x1, x2),
    top: Math.min(y1, y2),
    bottom: Math.max(y1, y2),
  };
}
