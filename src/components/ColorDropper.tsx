import { useEffect, useRef, useState } from "react";
import { colorAt, setWindowPicker } from "../lib/pickColor";

interface Pick {
  done: (color: string | null) => void;
}

/**
 * The colour picker for systems that have none of their own (Linux): the next click anywhere in
 * the window takes the colour under it. Shown once, at the root of the app.
 */
export default function ColorDropper() {
  const [pick, setPick] = useState<Pick | null>(null);
  const [at, setAt] = useState<{ x: number; y: number; color: string } | null>(null);
  const layer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setWindowPicker(
      () =>
        new Promise((resolve) => {
          setAt(null);
          setPick({
            done: (color) => {
              setPick(null);
              resolve(color);
            },
          });
        }),
    );
    return () => setWindowPicker(undefined);
  }, []);

  useEffect(() => {
    if (!pick) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      pick.done(null);
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [pick]);

  if (!pick) return null;
  return (
    <div
      ref={layer}
      className="color-dropper"
      // Text being typed keeps the cursor.
      onMouseDown={(event) => event.preventDefault()}
      onPointerMove={({ clientX: x, clientY: y }) =>
        setAt({ x, y, color: colorAt(x, y, layer.current) })
      }
      onClick={({ clientX, clientY }) => pick.done(colorAt(clientX, clientY, layer.current))}
    >
      {at && (
        <span className="color-dropper-tip" style={{ left: at.x, top: at.y }}>
          <span style={{ background: at.color }} />
          {at.color}
        </span>
      )}
    </div>
  );
}
