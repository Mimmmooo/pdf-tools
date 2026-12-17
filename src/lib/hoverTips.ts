/** Helpers for the hover tips on icon buttons (see components/HoverTips). */

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** "Ctrl+S" becomes "⌘S" on a Mac. */
export function shortcutLabel(shortcut: string): string {
  if (!isMac) return shortcut.replace(/Mod\+/g, "Ctrl+");
  return shortcut
    .replace(/(Mod|Ctrl|Cmd)\+/g, "⌘")
    .replace(/Shift\+/g, "⇧")
    .replace(/Alt\+/g, "⌥");
}

/** Space kept between a tip and the edges of the window. */
const EDGE = 8;

/** Left side of a tip: centred on its control, but always completely inside the window. */
export function tipLeft(center: number, width: number, windowWidth: number): number {
  return Math.max(EDGE, Math.min(center - width / 2, windowWidth - width - EDGE));
}

/** The control a pointer is over and the name to show for it, if any. */
export function tipFor(target: EventTarget | null): { element: Element; text: string } | null {
  if (!(target instanceof Element)) return null;
  const element = target.closest(
    "[data-tip], button, [role='tab'], [role='radio'], select, input[type='color'], a[aria-label]",
  );
  if (!element) return null;
  const text = (
    element.getAttribute("data-tip") ??
    element.getAttribute("aria-label") ??
    element.closest("label")?.getAttribute("data-tip") ??
    ""
  ).trim();
  if (!text) return null;
  // A button that already says its name needs no tip.
  if (!element.hasAttribute("data-tip") && element.textContent?.trim() === text) return null;
  return { element, text };
}
