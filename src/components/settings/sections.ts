import { Info, Keyboard, Palette, RefreshCw, SlidersHorizontal, Sparkles } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type SettingsSection =
  | "themes"
  | "preferences"
  | "updates"
  | "whats-new"
  | "shortcuts"
  | "about";

export const SECTIONS: Array<{ id: SettingsSection; title: string; icon: LucideIcon }> = [
  { id: "themes", title: "Themes", icon: Palette },
  { id: "preferences", title: "Preferences", icon: SlidersHorizontal },
  { id: "updates", title: "Updates", icon: RefreshCw },
  { id: "whats-new", title: "What’s new", icon: Sparkles },
  { id: "shortcuts", title: "Shortcuts", icon: Keyboard },
  { id: "about", title: "About", icon: Info },
];
