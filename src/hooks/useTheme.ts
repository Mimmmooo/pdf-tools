import { useEffect, useState } from "react";
import { getInitialDarkMode } from "../lib/theme";

const THEME_STORAGE_KEY = "pdf-studio-theme";

function readStoredTheme(): string | null {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function useTheme() {
  const [dark, setDark] = useState(() =>
    getInitialDarkMode(
      readStoredTheme(),
      window.matchMedia("(prefers-color-scheme: dark)").matches,
    ),
  );

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, dark ? "dark" : "light");
    } catch {
      // Storage can be unavailable (private mode); the theme still applies.
    }
  }, [dark]);

  return { dark, toggleTheme: () => setDark((value) => !value) };
}
