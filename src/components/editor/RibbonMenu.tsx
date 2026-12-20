import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { isPickingColor } from "../../lib/pickColor";

/**
 * A button of the ribbon with a panel under it. The panel is part of the ribbon, not of the
 * page's top layer, so text being typed stays open while it is used.
 */
export default function RibbonMenu({
  label,
  icon,
  className = "",
  panelClass = "",
  children,
}: {
  label: string;
  /** What the button shows. */
  icon: ReactNode;
  className?: string;
  panelClass?: string;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element;
      if (isPickingColor()) return;
      // Clicking in the text moves the cursor there; the panel stays open for it.
      if (!rootRef.current?.contains(target) && !target.closest(".ann-editor")) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || isPickingColor()) return;
      event.stopPropagation();
      event.preventDefault();
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  // Under the button, but inside the window.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;
    const { left, right } = panel.getBoundingClientRect();
    const shift = Math.max(12 - left, Math.min(0, window.innerWidth - 12 - right));
    if (shift) panel.style.marginLeft = `${shift}px`;
  }, [open]);

  return (
    <div className="ribbon-menu" ref={rootRef}>
      <button
        type="button"
        className={`tool-button ${className}`}
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {icon}
      </button>
      {open && (
        <div
          ref={panelRef}
          className={`ribbon-panel ${panelClass}`}
          role="group"
          aria-label={label}
        >
          {typeof children === "function" ? children(() => setOpen(false)) : children}
        </div>
      )}
    </div>
  );
}
