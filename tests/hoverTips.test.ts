import { describe, expect, it } from "vitest";
import { shortcutLabel } from "../src/lib/hoverTips";

describe("hover tip shortcuts", () => {
  it("writes shortcuts for the computer the app runs on", () => {
    const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
    if (mac) {
      expect(shortcutLabel("Mod+Shift+Z")).toBe("⌘⇧Z");
      expect(shortcutLabel("Mod+S")).toBe("⌘S");
    } else {
      expect(shortcutLabel("Mod+Shift+Z")).toBe("Ctrl+Shift+Z");
      expect(shortcutLabel("Mod+S")).toBe("Ctrl+S");
    }
    expect(shortcutLabel("Esc")).toBe("Esc");
  });
});
