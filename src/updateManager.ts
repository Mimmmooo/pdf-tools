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
  "https://api.github.com/repos/Mimmmooo/pdf-tools/releases?per_page=50";

export function compareVersions(left: string, right: string): number {
  const parse = (value: string) => {
    const match = value.replace(/^v/i, "").match(
      /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/,
    );
    if (!match) throw new Error(\`Invalid version: \${value}\`);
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
  const response = await fetch(RELEASES_API_URL, {
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    signal,
  });
  if (!response.ok) {
    throw new Error(
      response.status === 403
        ? "GitHub rate limit reached. Try again later."
        : \`GitHub release check failed (HTTP \${response.status}).\`,
    );
  }
  const releases = (await response.json()) as AppRelease[];
  return releases
    .filter((release) => !release.draft && !release.prerelease)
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
    return Array.isArray(parsed) ? (parsed as UpdateHistoryRecord[]) : [];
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
    kind:
      compareVersions(currentVersion, previousVersion) < 0
        ? "rolled-back"
        : "updated",
  };
  const history = readUpdateHistory(storage);
  storage.setItem(
    UPDATE_HISTORY_KEY,
    JSON.stringify([record, ...history].slice(0, 100)),
  );
  return record;
}
