import { normalizeBox } from "../../lib/annotations";
import type { Box } from "../../lib/annotations";
import { movedPlace } from "../../lib/movedPictures";
import type { MovedPicture } from "../../lib/movedPictures";
import type { PDFPageProxy } from "../../lib/pdfjs";
import { NOTHING_HIDDEN } from "../../lib/underPictures";
import type { HiddenText } from "../../lib/underPictures";

/**
 * Put the selectable text of pictures that were moved where the pictures are now, and take away
 * that of pictures that were removed, until they are written into the page. Text hidden under a
 * picture painted over it is taken away too. `rotation` is how far the page is turned on screen,
 * beyond its own rotation.
 */
export function moveLayerText(
  container: HTMLElement,
  page: PDFPageProxy,
  rotation: number,
  moved: readonly MovedPicture[],
  hidden: HiddenText = NOTHING_HIDDEN,
) {
  const view = page.getViewport({ scale: 1, rotation: (page.rotate + rotation) % 360 });
  const layer = hidden === NOTHING_HIDDEN ? null : container.getBoundingClientRect();
  for (const element of container.querySelectorAll<HTMLElement>("span, br")) {
    const { style, dataset } = element;
    // As the text layer put it, before any move.
    if (dataset.left !== undefined) {
      style.left = dataset.left;
      style.top = dataset.top ?? "";
      style.transform = dataset.transform ?? "";
      style.display = "";
    }
    if (!style.left.endsWith("%") || !style.top.endsWith("%")) continue;
    const [left, top] = [parseFloat(style.left) / 100, parseFloat(style.top) / 100];
    const at = view.convertToPdfPoint(left * view.width, top * view.height) as [number, number];
    let gone = false;
    // The words read from the pictures stand over the text they hide.
    const own = element.tagName === "SPAN" && !element.classList.contains("picture-text");
    if (layer && layer.width > 0 && layer.height > 0 && own) {
      const shown = element.getBoundingClientRect();
      const end = view.convertToPdfPoint(
        (left + shown.width / layer.width) * view.width,
        (top + shown.height / layer.height) * view.height,
      ) as [number, number];
      gone = hidden(normalizeBox(at[0], at[1], end[0], end[1]));
    }
    if (!gone && moved.length === 0) continue;
    const place = gone ? null : movedPlace([at[0], at[1], at[0], at[1]] as Box, moved);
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
