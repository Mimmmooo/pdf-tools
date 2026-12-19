import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import type { LucideIcon } from "lucide-react";
import {
  ChevronDown,
  Circle,
  ImagePlus,
  Minus,
  MoveUpRight,
  Plus,
  Sigma,
  Square,
  StickyNote,
  Type,
} from "lucide-react";
import type { EditTool } from "./tools";

const ITEMS: Array<{ tool: EditTool; label: string; icon: LucideIcon }> = [
  { tool: "text", label: "Text box", icon: Type },
  { tool: "note", label: "Sticky note", icon: StickyNote },
  { tool: "rectangle", label: "Rectangle", icon: Square },
  { tool: "ellipse", label: "Ellipse", icon: Circle },
  { tool: "line", label: "Line", icon: Minus },
  { tool: "arrow", label: "Arrow", icon: MoveUpRight },
];

/**
 * Everything that can be added to a page, in one menu. These tools are only here, not on the
 * ribbon too; while one is in use, the button shows it.
 */
export default function InsertMenu({
  tool,
  onPicture,
  onEquation,
  onTool,
}: {
  tool: EditTool;
  onPicture: () => void;
  onEquation: () => void;
  onTool: (tool: EditTool) => void;
}) {
  const current = ITEMS.find((item) => item.tool === tool);
  const Icon = current?.icon ?? Plus;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className={`insert-button${current ? " is-active" : ""}`}>
        <Icon size={16} /> {current?.label ?? "Insert"} <ChevronDown size={14} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="menu"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          // The focus goes to the new item, not back to the button.
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          <DropdownMenu.Item className="menu-item" onSelect={onPicture}>
            <ImagePlus size={16} /> Picture…
          </DropdownMenu.Item>
          <DropdownMenu.Item className="menu-item" onSelect={onEquation}>
            <Sigma size={16} /> Equation…
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="menu-separator" />
          {ITEMS.map(({ tool: value, label, icon: ItemIcon }) => (
            <DropdownMenu.Item
              key={value}
              className="menu-item"
              aria-current={value === tool || undefined}
              onSelect={() => onTool(value)}
            >
              <ItemIcon size={16} /> {label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
