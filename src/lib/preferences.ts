import { BUILT_IN_THEMES, DEFAULT_DARK, DEFAULT_LIGHT, isHexColor, SYSTEM_THEME } from "./theme";
import type { Theme } from "./theme";

/** What happens when a new version is out. */
export type UpdateMode = "off" | "notify" | "download" | "install";
export type UpdateFrequency = "launch" | "daily" | "weekly";
/** Language the dictionary shows meanings in. */
export type DictionaryLanguage = "bn" | "en";
export type DefaultZoom = "actual" | "fit-width";

export interface Preferences {
  theme: string;
  /** The light and dark themes used last, for the sun/moon button. */
  lastLight: string;
  lastDark: string;
  customThemes: Theme[];
  reduceMotion: boolean;
  defaultZoom: DefaultZoom;
  showThumbnails: boolean;
  /** Make the text in pictures and scans selectable. */
  readPictures: boolean;
  rememberRecent: boolean;
  dictionaryLanguage: DictionaryLanguage;
  updateMode: UpdateMode;
  updateFrequency: UpdateFrequency;
  /** Version the user chose not to be told about again. */
  skippedVersion: string | null;
  /** Time of the last update check (ms since 1970), 0 for never. */
  lastUpdateCheck: number;
  /** App version that ran last, to point out what's new after an update. */
  lastVersion: string | null;
  /** How often the app was started, up to the moment it asks for a star on GitHub. */
  launches: number;
  /** The one-time request for a star was answered. */
  starAnswered: boolean;
}

export const DEFAULT_PREFERENCES: Preferences = {
  theme: SYSTEM_THEME,
  lastLight: DEFAULT_LIGHT,
  lastDark: DEFAULT_DARK,
  customThemes: [],
  reduceMotion: false,
  defaultZoom: "actual",
  showThumbnails: true,
  readPictures: true,
  rememberRecent: true,
  dictionaryLanguage: "bn",
  updateMode: "notify",
  updateFrequency: "daily",
  skippedVersion: null,
  lastUpdateCheck: 0,
  lastVersion: null,
  launches: 0,
  starAnswered: false,
};

/** Ask for a star only once someone has come back to the app a few times. */
export const STAR_AFTER_LAUNCHES = 5;

export const MAX_THEME_NAME = 30;

function parseTheme(value: unknown): Theme | null {
  if (typeof value !== "object" || value === null) return null;
  const { id, name, background, accent, accent2 } = value as Record<string, unknown>;
  if (typeof id !== "string" || typeof name !== "string" || !id.startsWith("custom-")) return null;
  if (!isHexColor(background) || !isHexColor(accent) || !isHexColor(accent2)) return null;
  return { id, name: name.slice(0, MAX_THEME_NAME), background, accent, accent2 };
}

const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

/**
 * Read saved preferences. Anything missing or damaged falls back to its default.
 * `legacyTheme` is the "dark"/"light" choice saved by versions before 0.7.
 */
export function parsePreferences(saved: string | null, legacyTheme: string | null): Preferences {
  const defaults = DEFAULT_PREFERENCES;
  let raw: Record<string, unknown> = {};
  try {
    const value: unknown = JSON.parse(saved ?? "{}");
    if (typeof value === "object" && value !== null) raw = value as Record<string, unknown>;
  } catch {
    // Damaged settings: start from the defaults.
  }

  const customThemes = Array.isArray(raw.customThemes)
    ? raw.customThemes.map(parseTheme).filter((theme) => theme !== null)
    : [];
  const ids = [...BUILT_IN_THEMES, ...customThemes].map((theme) => theme.id);
  const legacy =
    legacyTheme === "dark" ? DEFAULT_DARK : legacyTheme === "light" ? DEFAULT_LIGHT : SYSTEM_THEME;
  const flag = (value: unknown, fallback: boolean) =>
    typeof value === "boolean" ? value : fallback;
  const text = (value: unknown) => (typeof value === "string" ? value : null);

  return {
    theme: oneOf(
      raw.theme,
      [...ids, SYSTEM_THEME],
      raw.theme === undefined ? legacy : SYSTEM_THEME,
    ),
    lastLight: oneOf(raw.lastLight, ids, defaults.lastLight),
    lastDark: oneOf(raw.lastDark, ids, defaults.lastDark),
    customThemes,
    reduceMotion: flag(raw.reduceMotion, defaults.reduceMotion),
    defaultZoom: oneOf(raw.defaultZoom, ["actual", "fit-width"], defaults.defaultZoom),
    showThumbnails: flag(raw.showThumbnails, defaults.showThumbnails),
    readPictures: flag(raw.readPictures, defaults.readPictures),
    rememberRecent: flag(raw.rememberRecent, defaults.rememberRecent),
    dictionaryLanguage: oneOf(raw.dictionaryLanguage, ["bn", "en"], defaults.dictionaryLanguage),
    updateMode: oneOf(
      raw.updateMode,
      ["off", "notify", "download", "install"],
      defaults.updateMode,
    ),
    updateFrequency: oneOf(
      raw.updateFrequency,
      ["launch", "daily", "weekly"],
      defaults.updateFrequency,
    ),
    skippedVersion: text(raw.skippedVersion),
    lastUpdateCheck:
      typeof raw.lastUpdateCheck === "number" && raw.lastUpdateCheck > 0 ? raw.lastUpdateCheck : 0,
    lastVersion: text(raw.lastVersion),
    launches: typeof raw.launches === "number" && raw.launches > 0 ? Math.floor(raw.launches) : 0,
    starAnswered: flag(raw.starAnswered, defaults.starAnswered),
  };
}
