import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { shortcutLabel, tipFor, tipLeft } from "../lib/hoverTips";

/** How long the pointer rests on a control before its name shows. */
const SHOW_DELAY = 350;
/** Once one tip is showing, moving to the next control shows its tip at once. */
const WARM_WINDOW = 600;

interface Tip {
  text: string;
  shortcut?: string;
  /** Middle of the control. */
  center: number;
  top: number;
  above: boolean;
}

/**
 * Names of icon buttons, shown in a small glass label when the pointer rests on them (and when
 * they get keyboard focus). One listener serves the whole app: any button, tab or swatch with an
 * aria-label or data-tip gets a tip; `data-shortcut` ("Mod+S") adds its keyboard shortcut.
 */
export default function HoverTips() {
  const [tip, setTip] = useState<Tip | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const current = useRef<Element | null>(null);
  const lastHidden = useRef(0);
  const box = useRef<HTMLDivElement>(null);

  // The width is known only once the text is on the page; this runs before it is painted.
  useLayoutEffect(() => {
    if (!tip || !box.current) return;
    const width = box.current.getBoundingClientRect().width;
    box.current.style.left = `${tipLeft(tip.center, width, window.innerWidth)}px`;
  }, [tip]);

  useEffect(() => {
    const hide = () => {
      window.clearTimeout(timer.current);
      if (current.current) lastHidden.current = Date.now();
      current.current = null;
      setTip(null);
    };

    const show = (element: Element, text: string) => {
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      const above = rect.bottom + 40 > window.innerHeight;
      setTip({
        text,
        shortcut: element.getAttribute("data-shortcut") ?? undefined,
        center: rect.left + rect.width / 2,
        top: above ? rect.top - 8 : rect.bottom + 8,
        above,
      });
    };

    const start = (target: EventTarget | null, immediate = false) => {
      const found = tipFor(target);
      if (!found) {
        if (current.current) hide();
        return;
      }
      if (found.element === current.current) return;
      window.clearTimeout(timer.current);
      current.current = found.element;
      setTip(null);
      const warm = Date.now() - lastHidden.current < WARM_WINDOW;
      timer.current = window.setTimeout(
        () => {
          if (current.current === found.element && found.element.isConnected) {
            show(found.element, found.text);
          }
        },
        immediate || warm ? 0 : SHOW_DELAY,
      );
    };

    const onOver = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      start(event.target);
    };
    const onOut = (event: PointerEvent) => {
      if (!current.current) return;
      const next = event.relatedTarget;
      if (next instanceof Node && current.current.contains(next)) return;
      hide();
    };
    const onFocus = (event: FocusEvent) => {
      // Only keyboard focus: a click also focuses, and the pointer tip covers that case.
      const element = event.target;
      if (element instanceof HTMLElement && element.matches(":focus-visible")) {
        start(element, true);
      }
    };

    document.addEventListener("pointerover", onOver, true);
    document.addEventListener("pointerout", onOut, true);
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("focusin", onFocus, true);
    document.addEventListener("focusout", hide, true);
    document.addEventListener("keydown", hide, true);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    return () => {
      window.clearTimeout(timer.current);
      document.removeEventListener("pointerover", onOver, true);
      document.removeEventListener("pointerout", onOut, true);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("focusin", onFocus, true);
      document.removeEventListener("focusout", hide, true);
      document.removeEventListener("keydown", hide, true);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
    };
  }, []);

  if (!tip) return null;
  return (
    <div
      ref={box}
      className={`hover-tip${tip.above ? " is-above" : ""}`}
      role="tooltip"
      style={{ top: tip.top }}
    >
      {tip.text}
      {tip.shortcut && <kbd>{shortcutLabel(tip.shortcut)}</kbd>}
    </div>
  );
}
