import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import type { LucideIcon } from "lucide-react";
import {
  ChevronDown,
  Circle,
  ImagePlus,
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
  { tool: "arrow", label: "Arrow", icon: MoveUpRight },
];

/** Everything that can be added to a page, in one menu. */
export default function InsertMenu({
  onPicture,
  onEquation,
  onTool,
}: {
  onPicture: () => void;
  onEquation: () => void;
  onTool: (tool: EditTool) => void;
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className="insert-button">
        <Plus size={16} /> Insert <ChevronDown size={14} />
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
          {ITEMS.map(({ tool, label, icon: Icon }) => (
            <DropdownMenu.Item key={tool} className="menu-item" onSelect={() => onTool(tool)}>
              <Icon size={16} /> {label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
