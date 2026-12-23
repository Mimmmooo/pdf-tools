import type { Box } from "../../lib/annotations";
import { movedPlace } from "../../lib/movedPictures";
import type { MovedPicture } from "../../lib/movedPictures";
import type { PDFPageProxy } from "../../lib/pdfjs";

/**
 * Put the selectable text of pictures that were moved where the pictures are now, and take away
 * that of pictures that were removed, until they are written into the page. `rotation` is how
 * far the page is turned on screen, beyond its own rotation.
 */
export function moveLayerText(
  container: HTMLElement,
  page: PDFPageProxy,
  rotation: number,
  moved: readonly MovedPicture[],
) {
  const view = page.getViewport({ scale: 1, rotation: (page.rotate + rotation) % 360 });
  for (const element of container.querySelectorAll<HTMLElement>("span, br")) {
    const { style, dataset } = element;
    // As the text layer put it, before any move.
    if (dataset.left !== undefined) {
      style.left = dataset.left;
      style.top = dataset.top ?? "";
      style.transform = dataset.transform ?? "";
      style.display = "";
    }
    if (moved.length === 0 || !style.left.endsWith("%") || !style.top.endsWith("%")) continue;
    const at = view.convertToPdfPoint(
      (parseFloat(style.left) / 100) * view.width,
      (parseFloat(style.top) / 100) * view.height,
    ) as [number, number];
    const place = movedPlace([at[0], at[1], at[0], at[1]] as Box, moved);
    if (place && place[0] === at[0] && place[1] === at[1]) continue;
    dataset.left = style.left;
    dataset.top = style.top;
    dataset.transform = style.transform;
    if (!place) {
      style.display = "none";
      continue;
    }
    const [x, y] = view.convertToViewportPoint(place[0], place[1]) as [number, number];
    style.left = `${(x / view.width) * 100}%`;
    style.top = `${(y / view.height) * 100}%`;
    // As much larger or smaller as the picture now is.
    const one = movedPlace([at[0], at[1] - 1, at[0], at[1]] as Box, moved);
    const scale = one ? one[3] - one[1] : 1;
    if (Math.abs(scale - 1) > 0.01) {
      style.transformOrigin = "0 0";
      style.transform = `scale(${scale}) ${style.transform}`.trim();
    }
  }
}
