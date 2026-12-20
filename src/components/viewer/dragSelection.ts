import { alongLines, isApart, isTowards, nearestText, placeOf } from "../../lib/nearestText";
import type { TextPlace } from "../../lib/nearestText";

/**
 * Selecting text by dragging. Browsers only find the letter under the pointer when it is exactly
 * over one; between lines, beside them and in the margins of a picture they select up to the end
 * of the page, or nothing. Here the pointer always belongs to the nearest text.
 */

interface Piece {
  node: Text;
  /** Places on the screen, measured from the corner of the text layer. */
  place: TextPlace;
  angle: number;
}

interface Layer {
  element: HTMLElement;
  pieces: Piece[];
  /** How the lines of the page run, in degrees clockwise. */
  angle: number;
}

/** A drag shorter than this, in pixels, is a click. */
const CLICK = 3;
/** This near the edge of the window the pages start to scroll. */
const EDGE = 28;

const turnOf = (transform: string) => Number(/rotate\((-?[\d.]+)deg\)/.exec(transform)?.[1] ?? 0);

function readLayer(element: HTMLElement): Layer {
  const corner = element.getBoundingClientRect();
  const turned = Number(element.dataset.mainRotation ?? 0);
  const pieces: Piece[] = [];
  const angles = new Map<number, number>();
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || !node.textContent) continue;
    const rect = parent.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    const angle = (((turned + turnOf(parent.style.transform)) % 360) + 360) % 360;
    const box = {
      left: rect.left - corner.left,
      right: rect.right - corner.left,
      top: rect.top - corner.top,
      bottom: rect.bottom - corner.top,
    };
    pieces.push({ node: node as Text, place: placeOf(box, angle), angle });
    angles.set(angle, (angles.get(angle) ?? 0) + node.textContent.length);
  }
  const angle = [...angles].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  return { element, pieces: pieces.filter((piece) => piece.angle === angle), angle };
}

let letters: Intl.Segmenter | null | undefined;

/** The places in a text where a letter ends, so signs stay with the letter they belong to. */
function letterEnds(text: string): number[] {
  letters ??= typeof Intl.Segmenter === "function" ? new Intl.Segmenter() : null;
  if (!letters) return Array.from({ length: text.length }, (_, index) => index + 1);
  return Array.from(letters.segment(text), ({ index, segment }) => index + segment.length);
}

/** How many letters of a piece lie before a point (`along`, on the screen). */
function offsetIn({ node, angle }: Piece, along: number): number {
  const range = document.createRange();
  range.setStart(node, 0);
  const stops = [0, ...letterEnds(node.data)];
  const placeAt = (stop: number) => {
    if (stop === 0) {
      range.setEnd(node, node.length);
      return placeOf(range.getBoundingClientRect(), angle).left;
    }
    range.setEnd(node, stop);
    return placeOf(range.getBoundingClientRect(), angle).right;
  };
  let low = 0;
  let high = stops.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (placeAt(stops[middle]) <= along) low = middle;
    else high = middle;
  }
  return along - placeAt(stops[low]) <= placeAt(stops[high]) - along ? stops[low] : stops[high];
}

interface Pointer {
  x: number;
  y: number;
}

interface Caret {
  node: Text;
  offset: number;
}

/** The piece of text a point on the screen belongs to, of those that `among` picks. */
function pieceAt(
  { element, pieces, angle }: Layer,
  { x, y }: Pointer,
  among: (place: TextPlace) => boolean = () => true,
): { piece: Piece; across: number } | null {
  const corner = element.getBoundingClientRect();
  const [along, across] = alongLines(angle, x - corner.left, y - corner.top);
  const chosen = pieces.filter(({ place }) => among(place));
  const index = nearestText(
    chosen.map(({ place }) => place),
    along,
    across,
  );
  return index < 0 ? null : { piece: chosen[index], across };
}

const caretIn = (piece: Piece, { x, y }: Pointer): Caret => ({
  node: piece.node,
  offset: offsetIn(piece, alongLines(piece.angle, x, y)[0]),
});

/**
 * Where a drag starts and ends. One that starts in the empty space between two lines, such as
 * the margin of a picture, takes only text on the side it goes to.
 */
function caretsOf(from: Pointer, start: Layer, to: Pointer, end: Layer): [Caret, Caret] | null {
  let first = pieceAt(start, from);
  let last = pieceAt(end, to);
  if (first && start === end && isApart(first.piece.place, first.across)) {
    const { across } = first;
    const corner = start.element.getBoundingClientRect();
    const [, goal] = alongLines(start.angle, to.x - corner.left, to.y - corner.top);
    const ahead = (place: TextPlace) => isTowards(place, across, goal);
    first = pieceAt(start, from, ahead) ?? first;
    last = pieceAt(end, to, ahead) ?? last;
  }
  return first && last ? [caretIn(first.piece, from), caretIn(last.piece, to)] : null;
}

/** The text layer nearest to a point: that of the page under it, or else of the closest page. */
function layerAt(root: ParentNode, x: number, y: number): HTMLElement | null {
  let best: HTMLElement | null = null;
  let least = Infinity;
  for (const element of root.querySelectorAll<HTMLElement>(".textLayer")) {
    const rect = element.getBoundingClientRect();
    const distance = Math.hypot(
      Math.max(rect.left - x, 0, x - rect.right),
      Math.max(rect.top - y, 0, y - rect.bottom),
    );
    if (distance >= least || !element.textContent) continue;
    least = distance;
    best = element;
  }
  return best;
}

/** Start selecting text at a press of the mouse on a text layer. */
export function startDragSelection(event: MouseEvent) {
  const start = (event.target as Element).closest<HTMLElement>(".textLayer");
  // Double and triple clicks select words and lines; the browser does that well.
  if (event.button !== 0 || event.detail > 1 || !start?.textContent) return;
  const scroller = start.closest<HTMLElement>(".page-scroller");
  const root = scroller ?? document;
  const selection = window.getSelection();
  if (!selection) return;
  event.preventDefault();
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();

  const layers = new Map<HTMLElement, Layer>();
  const layerOf = (element: HTMLElement): Layer => {
    let layer = layers.get(element);
    // Text that was read from pictures in the meantime is new in the layer.
    if (!layer || !layer.pieces.every(({ node }) => node.isConnected)) {
      layer = readLayer(element);
      layers.set(element, layer);
    }
    return layer;
  };

  const extending = event.shiftKey && selection.anchorNode?.isConnected;
  const from: Pointer = { x: event.clientX, y: event.clientY };
  // The page may scroll under the pointer, so the start is kept as a place on the page.
  const corner = start.getBoundingClientRect();
  const [startX, startY] = [from.x - corner.left, from.y - corner.top];
  let pointer = from;
  let moved = false;
  const extend = () => {
    const under = layerAt(root, pointer.x, pointer.y);
    if (!under) return;
    const end = layerOf(under);
    if (extending) {
      const focus = pieceAt(end, pointer);
      if (!focus) return;
      const { node, offset } = caretIn(focus.piece, pointer);
      selection.extend(node, offset);
      return;
    }
    if (!start.isConnected) return;
    const { left, top } = start.getBoundingClientRect();
    const carets = caretsOf({ x: left + startX, y: top + startY }, layerOf(start), pointer, end);
    if (!carets) return;
    const [anchor, focus] = carets;
    selection.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset);
  };
  if (extending) {
    moved = true;
    extend();
  } else selection.removeAllRanges();

  let frame = 0;
  const scrollAtEdge = () => {
    frame = 0;
    if (!scroller || !moved) return;
    const { top, bottom } = scroller.getBoundingClientRect();
    const over =
      pointer.y < top + EDGE
        ? pointer.y - top - EDGE
        : pointer.y > bottom - EDGE
          ? pointer.y - bottom + EDGE
          : 0;
    if (!over) return;
    const before = scroller.scrollTop;
    scroller.scrollTop += Math.max(-40, Math.min(40, over / 2));
    if (scroller.scrollTop === before) return;
    extend();
    frame = requestAnimationFrame(scrollAtEdge);
  };
  const onMove = (next: MouseEvent) => {
    // The button was released outside the window.
    if (next.buttons === 0) {
      stop();
      return;
    }
    pointer = { x: next.clientX, y: next.clientY };
    if (!moved && Math.hypot(pointer.x - from.x, pointer.y - from.y) < CLICK) return;
    moved = true;
    next.preventDefault();
    extend();
    if (!frame) frame = requestAnimationFrame(scrollAtEdge);
  };
  const onScroll = () => {
    if (moved) extend();
  };
  const stop = () => {
    cancelAnimationFrame(frame);
    document.removeEventListener("mousemove", onMove);
    document.removeEventListener("mouseup", stop, true);
    window.removeEventListener("blur", stop);
    scroller?.removeEventListener("scroll", onScroll);
  };
  document.addEventListener("mousemove", onMove);
  document.addEventListener("mouseup", stop, true);
  window.addEventListener("blur", stop);
  scroller?.addEventListener("scroll", onScroll, { passive: true });
}
