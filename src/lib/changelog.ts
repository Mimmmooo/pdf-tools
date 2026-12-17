/** Reads CHANGELOG.md, which is also the text of GitHub release notes and update pop-ups. */

export interface ReleaseNotes {
  version: string;
  date: string | null;
  items: string[];
  /** The systems this version was released for; missing when it was for all of them. */
  systems?: System[];
}

export type System = "macOS" | "Windows" | "Linux";
const SYSTEMS: System[] = ["macOS", "Windows", "Linux"];

/** The system this app runs on. */
export function currentSystem(): System {
  const agent = navigator.userAgent;
  return /Windows/.test(agent) ? "Windows" : /Mac/.test(agent) ? "macOS" : "Linux";
}

/** Leave out versions that were only released for other systems. */
export const releasesFor = (releases: ReleaseNotes[], system: System): ReleaseNotes[] =>
  releases.filter(({ systems }) => !systems || systems.includes(system));

/**
 * Sections start with "## 0.7.0 (2026-12-15)"; their "- " lists are the changes. A version for
 * some systems only names them: "## 0.9.1 (2026-12-20) [Windows, Linux]".
 */
export function parseChangelog(markdown: string): ReleaseNotes[] {
  const releases: ReleaseNotes[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^##\s+v?(\d+\.\d+\.\d+)(?:\s+\(([^)]+)\))?(?:\s+\[([^\]]+)\])?/.exec(line);
    if (heading) {
      const named = heading[3]?.split(",").map((name) => name.trim().toLowerCase());
      releases.push({
        version: heading[1],
        date: heading[2] ?? null,
        items: [],
        ...(named && { systems: SYSTEMS.filter((name) => named.includes(name.toLowerCase())) }),
      });
      continue;
    }
    const items = releases.at(-1)?.items;
    if (!items) continue;
    const item = /^[-*]\s+(.+)/.exec(line);
    if (item) items.push(item[1].trim());
    else if (/^\s+\S/.test(line) && items.length > 0) {
      items[items.length - 1] += ` ${line.trim()}`;
    }
  }
  return releases;
}

/** Negative when `a` is older than `b`, positive when newer, 0 when equal. */
export function compareVersions(a: string, b: string): number {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let index = 0; index < 3; index += 1) {
    const difference = (left[index] || 0) - (right[index] || 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** The releases a user gets by updating from `current`, newest first. */
export const newerReleases = (releases: ReleaseNotes[], current: string): ReleaseNotes[] =>
  releases.filter((release) => compareVersions(release.version, current) > 0);
