import { useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { ArrowLeft, BookOpen, Maximize, Minimize, Minus, Plus } from "lucide-react";
import { useAwake } from "../../hooks/useAwake";
import { shortcutLabel } from "../../lib/hoverTips";
import { formatZoom } from "../../lib/zoom";

const ZOOM_CHOICES = [0.5, 0.75, 1, 1.25, 1.5, 2];

interface ViewDockProps {
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomTo: (zoom: number) => void;
  onFitWidth: () => void;
  onFitPage: () => void;
  book: boolean;
  fullscreen: boolean;
  onToggleBook: () => void;
  onToggleFullscreen: () => void;
  /** The page to go back to after following a link or a contents entry. */
  returnPage: number | null;
  onReturn: () => void;
}

/**
 * Small pill in the bottom-right corner: zoom, two pages side by side, and full screen. It goes
 * away while the pointer rests, and comes back when it moves.
 */
export default function ViewDock({
  zoom,
  onZoomIn,
  onZoomOut,
  onZoomTo,
  onFitWidth,
  onFitPage,
  book,
  fullscreen,
  onToggleBook,
  onToggleFullscreen,
  returnPage,
  onReturn,
}: ViewDockProps) {
  const awake = useAwake(true);
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div
      className={`view-dock${awake || menuOpen ? " is-awake" : ""}`}
      role="toolbar"
      aria-label="Page view"
      // Keys keep going to the page after a click here.
      onMouseDown={(event) => event.preventDefault()}
    >
      {returnPage !== null && (
        <>
          <button className="tool-button dock-return" data-shortcut="Alt+←" onClick={onReturn}>
            <ArrowLeft size={15} /> Page {returnPage}
          </button>
          <span className="format-divider" />
        </>
      )}
      <button
        className="tool-button"
        aria-label="Zoom out"
        data-shortcut="Mod+-"
        onClick={onZoomOut}
      >
        <Minus size={16} />
      </button>
      <DropdownMenu.Root open={menuOpen} onOpenChange={setMenuOpen} modal={false}>
        <DropdownMenu.Trigger className="zoom-label" data-tip="Zoom">
          {formatZoom(zoom)}
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className="menu zoom-menu"
            side="top"
            sideOffset={8}
            collisionPadding={12}
            // Focus on the dock would keep it on screen.
            onCloseAutoFocus={(event) => event.preventDefault()}
          >
            <DropdownMenu.Item className="menu-item" onSelect={onFitWidth}>
              Fit to width
            </DropdownMenu.Item>
            <DropdownMenu.Item className="menu-item" onSelect={onFitPage}>
              Fit whole page
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="menu-separator" />
            {ZOOM_CHOICES.map((choice) => (
              <DropdownMenu.Item
                key={choice}
                className="menu-item"
                onSelect={() => onZoomTo(choice)}
              >
                {formatZoom(choice)}
                {choice === 1 && <kbd>{shortcutLabel("Mod+0")}</kbd>}
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <button className="tool-button" aria-label="Zoom in" data-shortcut="Mod+=" onClick={onZoomIn}>
        <Plus size={16} />
      </button>
      <span className="format-divider" />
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
