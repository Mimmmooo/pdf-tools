export interface ReleaseAsset {
  name: string;
  browser_download_url: string;
}

export interface AppRelease {
  tag_name: string;
  name: string;
  body: string | null;
  published_at: string | null;
  html_url: string;
  prerelease: boolean;
  draft: boolean;
  assets: ReleaseAsset[];
}

export interface UpdateHistoryRecord {
  fromVersion: string;
  toVersion: string;
  date: string;
  kind: "updated" | "rolled-back";
}

export const UPDATE_HISTORY_KEY = "pdf-studio-update-history";
export const INSTALLED_VERSION_KEY = "pdf-studio-installed-version";
export const RELEASES_API_URL =
  "https://api.github.com/repos/Mimmmooo/pdf-tools/releases?per_page=100&page=";

export function compareVersions(left: string, right: string): number {
  const parse = (value: string) => {
    const numeric = "(0|[1-9]\\d*)";
    const pattern = new RegExp(
      "^" +
        numeric +
        "\\." +
        numeric +
        "\\." +
        numeric +
        "(?:-([0-9A-Za-z.-]+))?(?:\\+[0-9A-Za-z.-]+)?$",
    );
    const match = value.replace(/^v/i, "").match(pattern);
    if (!match) throw new Error("Invalid version: " + value);
    return {
      major: Number(match[1]),
      minor: Number(match[2]),
      patch: Number(match[3]),
      prerelease: match[4] ?? null,
    };
  };

  const a = parse(left);
  const b = parse(right);
  for (const key of ["major", "minor", "patch"] as const) {
    if (a[key] !== b[key]) return a[key] > b[key] ? 1 : -1;
  }
  if (a.prerelease === b.prerelease) return 0;
  if (a.prerelease === null) return 1;
  if (b.prerelease === null) return -1;
  return a.prerelease.localeCompare(b.prerelease, undefined, {
    numeric: true,
  });
}

export async function fetchStableReleases(
  signal?: AbortSignal,
): Promise<AppRelease[]> {
  const allReleases: AppRelease[] = [];
  for (let page = 1; page <= 100; page += 1) {
    const response = await fetch(RELEASES_API_URL + page, {
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      signal,
    });
    if (!response.ok) {
      if (response.status === 404) {
        throw new Error(
          "The release repository is private or unavailable. " +
            "A public release feed is required for " +
            "unauthenticated update checks.",
        );
      }
      throw new Error(
        response.status === 403
          ? "GitHub rate limit reached. Try again later."
          : "GitHub release check failed (HTTP " + response.status + ").",
      );
    }
    const releases = (await response.json()) as AppRelease[];
    allReleases.push(...releases);
    if (releases.length < 100) break;
  }

  return allReleases
    .filter((release) => !release.draft && !release.prerelease)
    .filter((release) => {
      try {
        compareVersions(release.tag_name, release.tag_name);
        return true;
      } catch {
        return false;
      }
    })
    .sort((a, b) => compareVersions(b.tag_name, a.tag_name));
}

export function findPlatformAsset(
  release: AppRelease,
  platform: string,
): ReleaseAsset | undefined {
  const names = release.assets.map((asset) => ({
    asset,
    name: asset.name.toLowerCase(),
  }));
  if (platform === "windows") {
    return (
      names.find(({ name }) => name.endsWith(".msi"))?.asset ??
      names.find(({ name }) => name.endsWith(".exe"))?.asset
    );
  }
  if (platform === "macos") {
    return names.find(({ name }) => name.endsWith(".dmg"))?.asset;
  }
  return (
    names.find(({ name }) => name.endsWith(".appimage"))?.asset ??
    names.find(({ name }) => name.endsWith(".deb"))?.asset
  );
}

export function detectPlatform(userAgent: string): string {
  if (/windows/i.test(userAgent)) return "windows";
  if (/macintosh|mac os/i.test(userAgent)) return "macos";
  return "linux";
}

export function readUpdateHistory(
  storage: Pick<Storage, "getItem">,
): UpdateHistoryRecord[] {
  try {
    const value = storage.getItem(UPDATE_HISTORY_KEY);
    if (!value) return [];
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (record): record is UpdateHistoryRecord =>
        typeof record === "object" &&
        record !== null &&
        "fromVersion" in record &&
        typeof record.fromVersion === "string" &&
        "toVersion" in record &&
        typeof record.toVersion === "string" &&
        "date" in record &&
        typeof record.date === "string" &&
        "kind" in record &&
        (record.kind === "updated" || record.kind === "rolled-back"),
    );
  } catch {
    return [];
  }
}

export function recordVersionChange(
  storage: Pick<Storage, "getItem" | "setItem">,
  currentVersion: string,
  now = new Date().toISOString(),
): UpdateHistoryRecord | null {
  const previousVersion = storage.getItem(INSTALLED_VERSION_KEY);
  storage.setItem(INSTALLED_VERSION_KEY, currentVersion);
  if (!previousVersion || previousVersion === currentVersion) return null;

  const record: UpdateHistoryRecord = {
    fromVersion: previousVersion,
    toVersion: currentVersion,
    date: now,
    kind: (() => {
      try {
        return compareVersions(currentVersion, previousVersion) < 0
          ? "rolled-back"
          : "updated";
      } catch {
        return "updated";
      }
    })(),
  };
  const history = readUpdateHistory(storage);
  storage.setItem(
    UPDATE_HISTORY_KEY,
    JSON.stringify([record, ...history]),
  );
  return record;
}
