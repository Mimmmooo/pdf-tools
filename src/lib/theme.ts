/** Colour themes: the built-in ones, the user's own, and the CSS variables they turn into. */

export interface Theme {
  id: string;
  name: string;
  /** Window background, "#rrggbb". Text colours and light/dark follow from it. */
  background: string;
  /** Buttons, links and selections. */
  accent: string;
  /** Second colour of gradients. */
  accent2: string;
}

/** Daylight and Midnight are the two palettes written in styles.css; the rest are derived. */
export const DEFAULT_LIGHT = "daylight";
export const DEFAULT_DARK = "midnight";
/** Theme choice that follows the computer's light or dark appearance. */
export const SYSTEM_THEME = "system";

export const BUILT_IN_THEMES: Theme[] = [
  {
    id: DEFAULT_LIGHT,
    name: "Daylight",
    background: "#f7f8fd",
    accent: "#5b5bf0",
    accent2: "#8b5cf6",
  },
  { id: "sakura", name: "Sakura", background: "#fff5f8", accent: "#d6336c", accent2: "#f06595" },
  { id: "mint", name: "Mint", background: "#f2fbf7", accent: "#0b8a63", accent2: "#2bb3a3" },
  { id: "sky", name: "Sky", background: "#f1f8fe", accent: "#0b74c9", accent2: "#22a6d9" },
  { id: "paper", name: "Paper", background: "#faf5ea", accent: "#a85a1c", accent2: "#cf8a2e" },
  {
    id: DEFAULT_DARK,
    name: "Midnight",
    background: "#0f1124",
    accent: "#7b7bff",
    accent2: "#8b5cf6",
  },
  { id: "magenta", name: "Magenta", background: "#1c0a1d", accent: "#f04bc8", accent2: "#a445f5" },
  { id: "ocean", name: "Ocean", background: "#07192a", accent: "#2fa8f5", accent2: "#22d3c5" },
  { id: "forest", name: "Forest", background: "#0c1a14", accent: "#3ecf8e", accent2: "#9bd64a" },
  { id: "ember", name: "Ember", background: "#1d100c", accent: "#ff7a45", accent2: "#f5426c" },
  {
    id: "graphite",
    name: "Graphite",
    background: "#151617",
    accent: "#a9b4c2",
    accent2: "#7f8b9a",
  },
];

type Rgb = [number, number, number];

export const isHexColor = (value: unknown): value is string =>
  typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);

function toRgb(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

const toHex = (rgb: Rgb): string =>
  `#${rgb.map((part) => Math.round(part).toString(16).padStart(2, "0")).join("")}`;

/** `amount` of `b` mixed into `a`: 0 gives a, 1 gives b. */
export function mixColors(a: string, b: string, amount: number): string {
  const from = toRgb(a);
  const to = toRgb(b);
  return toHex(from.map((part, index) => part + (to[index] - part) * amount) as Rgb);
}

function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex).map((part) => {
    const channel = part / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, from 1 (same colour) to 21 (black on white). */
export function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** Move `color` toward `toward` until it can be read on `background`. */
function readable(color: string, background: string, toward: string, ratio: number): string {
  for (let amount = 0; amount < 1; amount += 0.05) {
    const candidate = mixColors(color, toward, amount);
    if (contrast(candidate, background) >= ratio) return candidate;
  }
  return toward;
}

/** Whether a background needs light text. */
export const isDarkColor = (background: string): boolean =>
  contrast(background, "#ffffff") > contrast(background, "#000000");

const channels = (hex: string): string => toRgb(hex).join(" ");

/**
 * Every colour variable of a theme, from its three colours. Text is always readable on the
 * background, whatever colours were picked.
 */
export function themeVariables(theme: Theme): Record<string, string> {
  const { background, accent, accent2 } = theme;
  const dark = isDarkColor(background);
  const extreme = dark ? "#ffffff" : "#000000";
  const surface = mixColors(background, "#ffffff", dark ? 0.06 : 0.8);
  const raised = mixColors(background, "#ffffff", dark ? 0.09 : 0.9);
  // Text sits on the raised glass too, so contrast is checked against the harder of the two.
  const base = dark ? raised : background;
  const ink = readable(mixColors(extreme, accent, 0.12), base, extreme, 10);
  const strong = readable(dark ? mixColors(accent, "#ffffff", 0.15) : accent, base, extreme, 4.5);
  const tint = mixColors(accent, "#ffffff", 0.65);
  return {
    "--paper": background,
    "--ink": ink,
    "--ink-soft": readable(mixColors(ink, background, 0.35), base, extreme, 4.5),
    "--ink-faint": readable(mixColors(ink, background, 0.5), base, extreme, 3.2),
    "--iris": accent,
    "--iris-rgb": channels(accent),
    "--iris-light": mixColors(accent, "#ffffff", 0.14),
    "--iris-strong": strong,
    "--violet": accent2,
    "--violet-rgb": channels(accent2),
    "--on-iris": contrast(accent, "#ffffff") >= 3 ? "#ffffff" : mixColors("#000000", accent, 0.12),
    "--mist": mixColors(background, dark ? mixColors(accent, "#ffffff", 0.5) : accent, 0.12),
    "--mist-strong": mixColors(background, dark ? mixColors(accent, "#ffffff", 0.5) : accent, 0.22),
    "--glass": `rgb(${channels(surface)} / 0.64)`,
    "--glass-strong": `rgb(${channels(raised)} / 0.9)`,
    "--glass-border": dark ? "rgb(255 255 255 / 0.08)" : "rgb(255 255 255 / 0.7)",
    "--surface": surface,
    "--sheet-top": dark ? mixColors(background, accent, 0.28) : "#ffffff",
    "--sheet-bottom": dark
      ? mixColors(background, accent, 0.18)
      : mixColors("#ffffff", accent, 0.08),
    "--tint": tint,
    "--tint-strong": mixColors(accent, "#ffffff", 0.45),
  };
}

export interface ThemeSettings {
  /** A theme id, or "system". */
  theme: string;
  customThemes: Theme[];
}

/** The theme to show; an unknown id (a deleted theme) falls back to the system's appearance. */
export function resolveTheme(settings: ThemeSettings, systemDark: boolean): Theme {
  const all = [...BUILT_IN_THEMES, ...settings.customThemes];
  const fallback = systemDark ? DEFAULT_DARK : DEFAULT_LIGHT;
  return (
    all.find((theme) => theme.id === settings.theme) ??
    BUILT_IN_THEMES.find((theme) => theme.id === fallback) ??
    BUILT_IN_THEMES[0]
  );
}

/** Show a theme by setting its variables on the page. */
export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  root.classList.toggle("dark", isDarkColor(theme.background));
  const fromStylesheet = theme.id === DEFAULT_LIGHT || theme.id === DEFAULT_DARK;
  for (const [name, value] of Object.entries(themeVariables(theme))) {
    if (fromStylesheet) root.style.removeProperty(name);
    else root.style.setProperty(name, value);
  }
}
