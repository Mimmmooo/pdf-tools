import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import packageJson from "../package.json";
import { compareVersions, newerReleases, parseChangelog, releasesFor } from "../src/lib/changelog";
import * as platform from "../src/lib/platform";
import { formatLastCheck, isCheckDue } from "../src/lib/updates";
import { usePreferencesStore } from "../src/store/preferencesStore";
import { installsOnQuit, useUpdateStore } from "../src/store/updateStore";

vi.mock("../src/lib/platform", () => ({
  checkForUpdate: vi.fn(),
  downloadUpdate: vi.fn(),
  installUpdate: vi.fn(),
  restartApp: vi.fn(),
}));

const HOUR = 60 * 60 * 1000;

describe("isCheckDue", () => {
  const now = 1_000 * HOUR;
  it("never checks when updates are off", () => {
    expect(isCheckDue("off", "launch", 0, now, true)).toBe(false);
  });
  it("checks at every start, or after a day or a week", () => {
    expect(isCheckDue("notify", "launch", now - 1, now, true)).toBe(true);
    expect(isCheckDue("notify", "launch", now - 1, now, false)).toBe(false);
    expect(isCheckDue("notify", "daily", now - 23 * HOUR, now, true)).toBe(false);
    expect(isCheckDue("notify", "daily", now - 24 * HOUR, now, true)).toBe(true);
    expect(isCheckDue("notify", "weekly", now - 48 * HOUR, now, true)).toBe(false);
  });
  it("recovers when the clock was set back", () => {
    expect(isCheckDue("notify", "weekly", now + HOUR, now, true)).toBe(true);
  });
  it("says when the last check was", () => {
    expect(formatLastCheck(0, now)).toBe("Not checked yet");
    expect(formatLastCheck(now - HOUR, now)).toBe("Checked 1 hour ago");
    expect(formatLastCheck(now - 49 * HOUR, now)).toBe("Checked 2 days ago");
  });
});

describe("changelog", () => {
  const text =
    "# Title\n- not a release\n## 0.10.0 (2026-12-20)\n\n- One\n  more\n- Two\n\n## v0.9.0\n- Old\n";
  it("reads versions, dates and wrapped items", () => {
    expect(parseChangelog(text)).toEqual([
      { version: "0.10.0", date: "2026-12-20", items: ["One more", "Two"] },
      { version: "0.9.0", date: null, items: ["Old"] },
    ]);
  });
  it("compares versions by number, not by letter", () => {
    expect(compareVersions("0.10.0", "0.9.0")).toBeGreaterThan(0);
    expect(newerReleases(parseChangelog(text), "0.9.0").map((r) => r.version)).toEqual(["0.10.0"]);
  });
  it("leaves out versions that were made for other systems", () => {
    const releases = parseChangelog(
      "## 1.0.2 (2027-01-02) [Windows, linux]\n- A\n## 1.0.1 [macOS]\n- B\n## 1.0.0\n- C\n",
    );
    expect(releases[0]).toMatchObject({ date: "2027-01-02", systems: ["Windows", "Linux"] });
    const versions = (system: "macOS" | "Linux") =>
      releasesFor(releases, system).map((release) => release.version);
    expect(versions("macOS")).toEqual(["1.0.1", "1.0.0"]);
    expect(versions("Linux")).toEqual(["1.0.2", "1.0.0"]);
  });
  it("has an entry for the current version, newest first", () => {
    const releases = parseChangelog(readFileSync("CHANGELOG.md", "utf8"));
    expect(releases[0].version).toBe(packageJson.version);
    expect(releases.every((release) => release.items.length > 0)).toBe(true);
  });
});

describe("update store", () => {
  const found = { version: "9.0.0", notes: "## 9.0.0\n- Faster", downloaded: false };
  const preferences = () => usePreferencesStore.getState();
  const updates = () => useUpdateStore.getState();

  beforeEach(() => {
    vi.clearAllMocks();
    preferences().update({ updateMode: "notify", skippedVersion: null });
    useUpdateStore.setState(useUpdateStore.getInitialState());
    vi.mocked(platform.checkForUpdate).mockResolvedValue(found);
    vi.mocked(platform.downloadUpdate).mockResolvedValue();
    vi.mocked(platform.installUpdate).mockResolvedValue();
  });

  it("shows what is new and waits for the user", async () => {
    await updates().check(true);
    expect(updates()).toMatchObject({ status: "available", promptOpen: true });
    expect(updates().notes[0].items).toEqual(["Faster"]);
    expect(platform.downloadUpdate).not.toHaveBeenCalled();
  });

  it("downloads in the background, then asks", async () => {
    preferences().update({ updateMode: "download" });
    await updates().check(true);
    expect(updates()).toMatchObject({ status: "ready", promptOpen: true });
    expect(installsOnQuit()).toBe(false);
  });

  it("installs on quit without asking when the user chose that", async () => {
    preferences().update({ updateMode: "install" });
    await updates().check(true);
    expect(updates()).toMatchObject({ status: "ready", promptOpen: false });
    expect(installsOnQuit()).toBe(true);
  });

  it("stays quiet about a skipped version", async () => {
    await updates().check(true);
    updates().skip();
    await updates().check(true);
    expect(updates().promptOpen).toBe(false);
  });

  it("fails quietly in the background but says so when asked", async () => {
    vi.mocked(platform.checkForUpdate).mockRejectedValue(new Error("offline"));
    await updates().check(true);
    expect(updates()).toMatchObject({ status: "idle", error: "", promptOpen: false });
    await updates().check(false);
    expect(updates().error).toContain("couldn’t check");
  });

  it("does not restart when the installation fails", async () => {
    vi.mocked(platform.installUpdate).mockRejectedValue("damaged");
    await updates().check(false);
    await updates().download();
    await updates().installAndRestart();
    expect(platform.restartApp).not.toHaveBeenCalled();
    expect(updates()).toMatchObject({ status: "available", promptOpen: true });
    expect(updates().error).toContain("damaged");
  });
});
