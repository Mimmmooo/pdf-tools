import { create } from "zustand";
import { clearPositions } from "../lib/readingPositions";
import { loadRecent, storeRecent, withRecent } from "../lib/recentFiles";
import { DEFAULT_PREFERENCES, parsePreferences } from "../lib/preferences";
import type { Preferences } from "../lib/preferences";
import {
  BUILT_IN_THEMES,
  DEFAULT_DARK,
  DEFAULT_LIGHT,
  isDarkColor,
  SYSTEM_THEME,
} from "../lib/theme";
import type { Theme } from "../lib/theme";

const STORAGE_KEY = "pdf-studio.preferences";
const LEGACY_THEME_KEY = "pdf-studio-theme";

function load(): Preferences {
  try {
    return parsePreferences(
      window.localStorage.getItem(STORAGE_KEY),
      window.localStorage.getItem(LEGACY_THEME_KEY),
    );
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

function save(preferences: Preferences): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Storage can be unavailable (private mode); preferences then last until the app closes.
  }
}

interface PreferencesState {
  preferences: Preferences;
  recentFiles: string[];
  update: (changes: Partial<Preferences>) => void;
  selectTheme: (id: string) => void;
  saveCustomTheme: (theme: Theme) => void;
  deleteCustomTheme: (id: string) => void;
  /** Back to the defaults. The user's own themes and update history are kept. */
  reset: () => void;
  addRecent: (paths: string[]) => void;
  removeRecent: (path: string) => void;
  clearRecent: () => void;
}

/** Changes that select a theme and remember it for the sun/moon button. */
function selection(id: string, customThemes: Theme[]): Partial<Preferences> {
  const theme = [...BUILT_IN_THEMES, ...customThemes].find((entry) => entry.id === id);
  if (!theme) return { theme: SYSTEM_THEME };
  return { theme: id, [isDarkColor(theme.background) ? "lastDark" : "lastLight"]: id };
}

export const usePreferencesStore = create<PreferencesState>()((set) => {
  const change = (update: (current: Preferences) => Partial<Preferences>) =>
    set((state) => {
      const preferences = { ...state.preferences, ...update(state.preferences) };
      save(preferences);
      return { preferences };
    });
  const changeRecent = (update: (current: string[]) => string[]) =>
    set((state) => {
      const recentFiles = update(state.recentFiles);
      storeRecent(recentFiles);
      return { recentFiles };
    });

  return {
    preferences: load(),
    recentFiles: typeof window === "undefined" ? [] : loadRecent(),

    update: (changes) => {
      change(() => changes);
      if (changes.rememberRecent === false) {
        changeRecent(() => []);
        clearPositions();
      }
    },

    selectTheme: (id) => change((current) => selection(id, current.customThemes)),

    saveCustomTheme: (theme) =>
      change((current) => {
        const exists = current.customThemes.some((entry) => entry.id === theme.id);
        const customThemes = exists
          ? current.customThemes.map((entry) => (entry.id === theme.id ? theme : entry))
          : [...current.customThemes, theme];
        // An edited theme may have changed from light to dark, or back.
        const lastLight = current.lastLight === theme.id ? DEFAULT_LIGHT : current.lastLight;
        const lastDark = current.lastDark === theme.id ? DEFAULT_DARK : current.lastDark;
        return { customThemes, lastLight, lastDark, ...selection(theme.id, customThemes) };
      }),

    deleteCustomTheme: (id) =>
      change((current) => {
        const deleted = current.customThemes.find((theme) => theme.id === id);
        const wasDark = deleted ? isDarkColor(deleted.background) : false;
        return {
          customThemes: current.customThemes.filter((theme) => theme.id !== id),
          lastLight: current.lastLight === id ? DEFAULT_LIGHT : current.lastLight,
          lastDark: current.lastDark === id ? DEFAULT_DARK : current.lastDark,
          // Stay light or dark, so deleting the theme in use does not flash the screen.
          theme: current.theme === id ? (wasDark ? DEFAULT_DARK : DEFAULT_LIGHT) : current.theme,
        };
      }),

    reset: () =>
      change((current) => ({
        ...DEFAULT_PREFERENCES,
        customThemes: current.customThemes,
        skippedVersion: current.skippedVersion,
        lastUpdateCheck: current.lastUpdateCheck,
        lastVersion: current.lastVersion,
        launches: current.launches,
        starAnswered: current.starAnswered,
      })),

    addRecent: (paths) =>
      set((state) => {
        if (!state.preferences.rememberRecent || paths.length === 0) return state;
        const recentFiles = withRecent(state.recentFiles, paths);
        storeRecent(recentFiles);
        return { recentFiles };
      }),
    removeRecent: (path) => changeRecent((list) => list.filter((entry) => entry !== path)),
    clearRecent: () => {
      changeRecent(() => []);
      clearPositions();
    },
  };
});
