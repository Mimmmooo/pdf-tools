/** Reads CHANGELOG.md, which is also the text of GitHub release notes and update pop-ups. */

export interface ReleaseNotes {
  version: string;
  date: string | null;
  items: string[];
}

/** Sections start with "## 0.7.0 (2026-12-15)"; their "- " lists are the changes. */
export function parseChangelog(markdown: string): ReleaseNotes[] {
  const releases: ReleaseNotes[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^##\s+v?(\d+\.\d+\.\d+)(?:\s+\(([^)]+)\))?/.exec(line);
    if (heading) {
      releases.push({ version: heading[1], date: heading[2] ?? null, items: [] });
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
