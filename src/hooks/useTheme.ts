import { useEffect, useSyncExternalStore } from "react";
import { updateAppWindow } from "../lib/appWindow";
import { applyTheme, isDarkColor, resolveTheme } from "../lib/theme";
import { usePreferencesStore } from "../store/preferencesStore";

const DARK_QUERY = "(prefers-color-scheme: dark)";
const systemPrefersDark = () => window.matchMedia(DARK_QUERY).matches;

function onSystemChange(listener: () => void): () => void {
  const query = window.matchMedia(DARK_QUERY);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/** Show the chosen theme and motion setting. Also used before the first render. */
export function applyPreferences(): void {
  const { preferences } = usePreferencesStore.getState();
  const theme = resolveTheme(preferences, systemPrefersDark());
  applyTheme(theme);
  updateAppWindow(theme);
  document.documentElement.classList.toggle("reduce-motion", preferences.reduceMotion);
}

/** Keeps the page in the chosen theme, and switches between the last light and dark ones. */
export function useTheme() {
  const preferences = usePreferencesStore((state) => state.preferences);
  const selectTheme = usePreferencesStore((state) => state.selectTheme);
  const systemDark = useSyncExternalStore(onSystemChange, systemPrefersDark);
  const dark = isDarkColor(resolveTheme(preferences, systemDark).background);

  useEffect(() => {
    applyPreferences();
  }, [preferences.theme, preferences.customThemes, preferences.reduceMotion, systemDark]);

  return {
    dark,
    toggleTheme: () => selectTheme(dark ? preferences.lastLight : preferences.lastDark),
  };
}
