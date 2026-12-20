import { useEffect, useRef, useState } from "react";
import { Pipette } from "lucide-react";
import { logError } from "../lib/log";
import { pickColor } from "../lib/pickColor";

/** Dragging through the colours gives many a second; only where it rests becomes a step. */
const SETTLE_MS = 250;

/** Takes the exact colour of any place that is clicked next. */
export function DropperButton({
  label = "Pick a colour from the screen",
  size = 16,
  onPick,
}: {
  label?: string;
  size?: number;
  onPick: (color: string) => void;
}) {
  return (
    <button
      type="button"
      className="tool-button dropper-button"
      aria-label={label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        pickColor().then(
          (color) => {
            if (color) onPick(color);
            document.querySelector<HTMLElement>(".ann-editor")?.focus();
          },
          (error: unknown) => logError("Picking a colour failed:", error),
        );
      }}
    >
      <Pipette size={size} />
    </button>
  );
}

/** Any colour: the system's colour window, and the dropper. */
export default function ColorInput({
  value,
  label,
  className = "color-input",
  live = false,
  onChange,
}: {
  value: string;
  label: string;
  className?: string;
  /** Pass on every colour while one is being chosen, for a preview that costs nothing. */
  live?: boolean;
  onChange: (color: string) => void;
}) {
  const [shown, setShown] = useState(value);
  useEffect(() => setShown(value), [value]);
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <span className="color-field">
      <input
        className={className}
        type="color"
        aria-label={label}
        value={shown}
        onChange={(event) => {
          const color = event.target.value;
          setShown(color);
          window.clearTimeout(timer.current);
          if (live) onChange(color);
          else timer.current = window.setTimeout(() => onChange(color), SETTLE_MS);
        }}
      />
      <DropperButton onPick={onChange} />
    </span>
  );
}
