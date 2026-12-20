import { useRef, useState } from "react";
import type { CSSProperties } from "react";

/**
 * From a hairline to a broad brush: a slider on a track that widens, with a dot as large as the
 * line. `sizes` are its stops, closer together where small differences show more.
 */
export default function SizeSlider({
  label,
  sizes,
  value,
  color,
  onChange,
  onPreview,
}: {
  label: string;
  sizes: readonly number[];
  value: number;
  /** Colour of the dot; a ring without one. */
  color?: string;
  /** The size that was chosen, when the slider is let go. */
  onChange: (size: number) => void;
  /** Every size on the way there. */
  onPreview?: (size: number | null) => void;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const draftRef = useRef<number | null>(null);
  const size = draft ?? value;
  const nearest = sizes.reduce(
    (best, stop, index) => (Math.abs(stop - size) < Math.abs(sizes[best] - size) ? index : best),
    0,
  );

  const finish = () => {
    const chosen = draftRef.current;
    if (chosen === null) return;
    draftRef.current = null;
    setDraft(null);
    onPreview?.(null);
    if (chosen !== value) onChange(chosen);
  };

  return (
    <label
      className="size-slider"
      style={{ "--at": nearest / (sizes.length - 1) } as CSSProperties}
    >
      <span className="size-dot" aria-hidden="true">
        <span
          className={color ? undefined : "is-ring"}
          style={{ width: Math.min(24, size), height: Math.min(24, size), background: color }}
        />
      </span>
      <span className="size-track">
        <input
          type="range"
          min={0}
          max={sizes.length - 1}
          step={1}
          value={nearest}
          aria-label={label}
          aria-valuetext={`${size} points`}
          onChange={(event) => {
            const next = sizes[Number(event.target.value)];
            draftRef.current = next;
            setDraft(next);
            onPreview?.(next);
          }}
          onPointerUp={finish}
          onKeyUp={finish}
          onBlur={finish}
        />
      </span>
      <output>{size}</output>
    </label>
  );
}
