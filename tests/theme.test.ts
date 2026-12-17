import { describe, expect, it } from "vitest";
import {
  BUILT_IN_THEMES,
  contrast,
  isDarkColor,
  mixColors,
  resolveTheme,
  themeVariables,
} from "../src/lib/theme";

const custom = (background: string, accent: string) => ({
  id: "custom-1",
  name: "Mine",
  background,
  accent,
  accent2: accent,
});

describe("themes", () => {
  it("mixes colours and measures contrast", () => {
    expect(mixColors("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21);
  });

  it("has unique ids, and both light and dark themes", () => {
    const ids = BUILT_IN_THEMES.map((theme) => theme.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(BUILT_IN_THEMES.some((theme) => isDarkColor(theme.background))).toBe(true);
    expect(BUILT_IN_THEMES.some((theme) => !isDarkColor(theme.background))).toBe(true);
  });

  const awkward = [
    custom("#808080", "#808080"),
    custom("#777777", "#ff0000"),
    custom("#ffff00", "#ffff66"),
    custom("#000000", "#000000"),
    custom("#ffffff", "#ffffff"),
  ];
  it.each([...BUILT_IN_THEMES, ...awkward])("keeps text readable on $background", (theme) => {
    const variables = themeVariables(theme);
    for (const name of ["--ink", "--ink-soft", "--iris-strong"]) {
      expect(contrast(variables[name], theme.background), name).toBeGreaterThanOrEqual(4);
    }
    expect(contrast(variables["--on-iris"], theme.accent)).toBeGreaterThanOrEqual(3);
  });

  it("follows the system, and falls back to it when a theme is gone", () => {
    const settings = { theme: "system", customThemes: [] };
    expect(resolveTheme(settings, true).id).toBe("midnight");
    expect(resolveTheme(settings, false).id).toBe("daylight");
    expect(resolveTheme({ ...settings, theme: "custom-gone" }, true).id).toBe("midnight");
    expect(resolveTheme({ ...settings, theme: "magenta" }, false).id).toBe("magenta");
  });
});
