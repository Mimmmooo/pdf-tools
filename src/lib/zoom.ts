export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 5;
export const ZOOM_STEPS = [0.25, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** Next preset zoom above (direction 1) or below (direction -1) the current one. */
export function stepZoom(current: number, direction: 1 | -1): number {
  if (direction === 1) {
    return ZOOM_STEPS.find((step) => step > current + 0.001) ?? MAX_ZOOM;
  }
  return [...ZOOM_STEPS].reverse().find((step) => step < current - 0.001) ?? MIN_ZOOM;
}

/** Zoom that makes a page of `pageWidth` points fill `containerWidth` pixels. */
export function fitWidthZoom(containerWidth: number, pageWidth: number, padding = 48): number {
  if (pageWidth <= 0 || containerWidth <= padding) return 1;
  return clampZoom((containerWidth - padding) / pageWidth);
}

export function nextRotation(rotation: number, delta: 90 | -90): number {
  return (((rotation + delta) % 360) + 360) % 360;
}

export function formatZoom(zoom: number): string {
  return `${Math.round(zoom * 100)}%`;
}

/** Zoom after one wheel step of a pinch (or Ctrl + wheel); negative deltaY zooms in. */
export function zoomFromWheel(current: number, deltaY: number): number {
  // A mouse-wheel notch (deltaY ~100) is capped to about 22%; trackpad pinch steps are tiny.
  const delta = Math.max(-40, Math.min(40, deltaY));
  return clampZoom(current * Math.exp(-delta * 0.005));
}

/**
 * Scroll offset that keeps the content point `content` (measured at the old zoom) under the
 * pointer at `pointer` pixels from the viewport edge, after zooming by `ratio`.
 */
export function anchoredScroll(content: number, pointer: number, ratio: number): number {
  return Math.max(0, content * ratio - pointer);
}
