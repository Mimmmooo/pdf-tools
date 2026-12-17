import { fileNameFromPath } from "./pdf/pdfFiles";

/** PDFs opened lately, newest first. Only their paths are kept, on this computer. */
const STORAGE_KEY = "pdf-studio.recent-files";
export const MAX_RECENT = 8;

export function withRecent(list: string[], paths: string[]): string[] {
  return [...new Set([...paths, ...list])].slice(0, MAX_RECENT);
}

export function parseRecent(saved: string | null): string[] {
  try {
    const value: unknown = JSON.parse(saved ?? "[]");
    if (!Array.isArray(value)) return [];
    return value.filter((path): path is string => typeof path === "string").slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

export function loadRecent(): string[] {
  try {
    return parseRecent(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
}

export function storeRecent(paths: string[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(paths));
  } catch {
    // Storage can be unavailable; the list then lasts until the app closes.
  }
}

/** File name and the folder it is in, for the list on the home screen. */
export function describeRecent(path: string): { name: string; folder: string } {
  const name = fileNameFromPath(path);
  const folder = path.slice(0, path.length - name.length).replace(/[\\/]$/, "");
  return { name, folder: folder.split(/[\\/]/).at(-1) ?? "" };
}
