import { invoke } from "@tauri-apps/api/core";
import { currentSystem } from "./changelog";
import { isDesktop } from "./platform";

interface EyeDropperWindow {
  EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> };
}

/** The picker inside the window, for systems without one for the whole screen. */
type PickInWindow = () => Promise<string | null>;
let pickInWindow: PickInWindow | undefined;

/** Set by the component that shows the picker (`ColorDropper`). */
export function setWindowPicker(picker: PickInWindow | undefined) {
  pickInWindow = picker;
}

let picking = false;

/** While a colour is picked the window may lose the focus; text being typed must stay open. */
export const isPickingColor = () => picking;

/**
 * Let the user click anywhere and give the colour of that very pixel as #rrggbb, or null when
 * they pressed Escape. Windows and Macs pick from the whole screen, Linux from the window.
 */
export async function pickColor(): Promise<string | null> {
  if (picking) return null;
  picking = true;
  try {
    const { EyeDropper } = window as EyeDropperWindow;
    if (EyeDropper) {
      try {
        return toHex((await new EyeDropper().open()).sRGBHex);
      } catch {
        // Escape.
        return null;
      }
    }
    if (isDesktop() && currentSystem() === "macOS") {
      return await invoke<string | null>("pick_screen_color");
    }
    return (await pickInWindow?.()) ?? null;
  } finally {
    picking = false;
  }
}

/** A colour as the pickers write it ("#A1B2C3", "rgb(1, 2, 3)") as #rrggbb; null without one. */
export function toHex(color: string): string | null {
  if (/^#[0-9a-f]{6}$/i.test(color)) return color.toLowerCase();
  const parts = parseRgba(color);
  return parts && flatten([parts]);
}

type Rgba = [number, number, number, number];

/** The pixel of a canvas at a place in the window. */
function canvasPixel(canvas: HTMLCanvasElement, x: number, y: number): Rgba | null {
  const box = canvas.getBoundingClientRect();
  const column = Math.floor(((x - box.left) / box.width) * canvas.width);
  const row = Math.floor(((y - box.top) / box.height) * canvas.height);
  const context = canvas.getContext("2d");
  if (!context || column < 0 || row < 0 || column >= canvas.width || row >= canvas.height) {
    return null;
  }
  const [r, g, b, a] = context.getImageData(column, row, 1, 1).data;
  return [r, g, b, a / 255];
}

/** A colour as `getComputedStyle` gives it. */
export function parseRgba(color: string): Rgba | null {
  const parts = /^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/.exec(color);
  return parts && [+parts[1], +parts[2], +parts[3], +(parts[4] ?? 1)];
}

/** See-through colours, the topmost first, on a white ground. */
export function flatten(layers: Rgba[]): string {
  let left = 1;
  const sum = [0, 0, 0];
  for (const [r, g, b, a] of [...layers, [255, 255, 255, 1] as Rgba]) {
    [r, g, b].forEach((value, index) => (sum[index] += value * a * left));
    left *= 1 - a;
  }
  return `#${sum.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`;
}

/** The colour of the window at a place: a page's pixel, a drawing, or what is behind it. */
export function colorAt(x: number, y: number, ignore: Element | null): string {
  const layers: Rgba[] = [];
  for (const element of document.elementsFromPoint(x, y)) {
    if (ignore?.contains(element)) continue;
    // Text on the page is drawn on the canvas; the layer for selecting it has no colours.
    if (element.closest(".textLayer")) continue;
    const style = getComputedStyle(element);
    let color: Rgba | null;
    if (element instanceof HTMLCanvasElement) color = canvasPixel(element, x, y);
    else if (element instanceof SVGGeometryElement) {
      color = parseRgba(style.stroke) ?? parseRgba(style.fill);
    } else color = parseRgba(style.backgroundColor);
    if (!color || color[3] === 0) continue;
    color[3] *= Number(style.opacity);
    layers.push(color);
    if (color[3] === 1) break;
  }
  return flatten(layers);
}
