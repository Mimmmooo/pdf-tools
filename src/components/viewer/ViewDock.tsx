import { BookOpen, Maximize, Minimize } from "lucide-react";
import { useAwake } from "../../hooks/useAwake";

interface ViewDockProps {
  book: boolean;
  fullscreen: boolean;
  onToggleBook: () => void;
  onToggleFullscreen: () => void;
}

/** Small pill in the bottom-right corner: two pages side by side, and full screen. */
export default function ViewDock({
  book,
  fullscreen,
  onToggleBook,
  onToggleFullscreen,
}: ViewDockProps) {
  const awake = useAwake(true);
  return (
    <div
      className={`view-dock${awake ? " is-awake" : ""}`}
      role="toolbar"
      aria-label="Page view"
      // Keys keep going to the page after a click here.
      onMouseDown={(event) => event.preventDefault()}
    >
      <button
        className="tool-button"
        aria-label={book ? "One page at a time" : "Book view (two pages)"}
        aria-pressed={book}
        onClick={onToggleBook}
      >
        <BookOpen size={16} />
      </button>
      <button
        className="tool-button"
        aria-label={fullscreen ? "Exit full screen" : "Full screen"}
        data-shortcut={fullscreen ? "Esc" : "Mod+Shift+F"}
        aria-pressed={fullscreen}
        onClick={onToggleFullscreen}
      >
        {fullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
      </button>
    </div>
  );
}
