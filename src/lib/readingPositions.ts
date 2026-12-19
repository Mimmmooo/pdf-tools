/** The page each PDF was left at. Files are known by their path, and stay on this computer. */
const STORAGE_KEY = "pdf-studio.reading-positions";
export const MAX_POSITIONS = 100;

/** Newest last, so the oldest are dropped first. */
export type ReadingPositions = Array<[path: string, page: number]>;

export function withPosition(
  positions: ReadingPositions,
  path: string,
  page: number,
): ReadingPositions {
  const others = positions.filter(([entry]) => entry !== path);
  // Page 1 is where a PDF opens anyway.
  return page > 1 ? [...others, [path, page] as [string, number]].slice(-MAX_POSITIONS) : others;
}

export function parsePositions(saved: string | null): ReadingPositions {
  try {
    const value: unknown = JSON.parse(saved ?? "[]");
    if (!Array.isArray(value)) return [];
    return value.filter(
      (entry): entry is [string, number] =>
        Array.isArray(entry) &&
        typeof entry[0] === "string" &&
        Number.isInteger(entry[1]) &&
        entry[1] > 0,
    );
  } catch {
    return [];
  }
}

const load = (): ReadingPositions => {
  try {
    return parsePositions(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
};

/** Tabs that were switched away from, also for PDFs without a path. */
const openTabs = new Map<string, number>();

export function readPosition(tab: string, path: string | null): number {
  return openTabs.get(tab) ?? load().find(([entry]) => entry === path)?.[1] ?? 1;
}

/** `keep`: also remember the page after the app closes. */
export function storePosition(tab: string, path: string | null, page: number, keep: boolean): void {
  openTabs.set(tab, page);
  if (!keep || !path) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(withPosition(load(), path, page)));
  } catch {
    // Storage can be unavailable; the place then lasts until the app closes.
  }
}

export function clearPositions(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing was stored.
  }
}
