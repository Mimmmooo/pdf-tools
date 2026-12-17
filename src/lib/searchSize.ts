/** Size of the search box, which the user can drag and the app remembers. */
export interface SearchSize {
  width: number;
  /** Height the list of matches may grow to. */
  list: number;
}

const STORAGE_KEY = "pdf-studio.search-size";
const DEFAULT: SearchSize = { width: 320, list: 240 };

const clamp = (value: unknown, low: number, high: number, fallback: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.round(Math.min(high, Math.max(low, value)))
    : fallback;

export const clampSearchSize = (size: Partial<SearchSize>): SearchSize => ({
  width: clamp(size.width, 260, 640, DEFAULT.width),
  list: clamp(size.list, 90, 700, DEFAULT.list),
});

export function loadSearchSize(): SearchSize {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}");
    return clampSearchSize(typeof saved === "object" && saved !== null ? saved : {});
  } catch {
    return DEFAULT;
  }
}

export function saveSearchSize(size: SearchSize): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(size));
  } catch {
    // Not remembered; the box still has its new size.
  }
}
