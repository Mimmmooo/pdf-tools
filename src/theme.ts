export function getInitialDarkMode(
  storedPreference: string | null,
  systemPrefersDark: boolean,
): boolean {
  if (storedPreference === "dark") return true;
  if (storedPreference === "light") return false;
  return systemPrefersDark;
}
