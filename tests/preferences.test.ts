import { describe, expect, it } from "vitest";
import { DEFAULT_PREFERENCES, parsePreferences } from "../src/lib/preferences";
import { describeRecent, MAX_RECENT, parseRecent, withRecent } from "../src/lib/recentFiles";

describe("parsePreferences", () => {
  it("uses the defaults on a first run and for damaged settings", () => {
    expect(parsePreferences(null, null)).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences("{oops", null)).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences("null", null)).toEqual(DEFAULT_PREFERENCES);
  });

  it("keeps the dark or light choice of versions before 0.7", () => {
    expect(parsePreferences(null, "dark").theme).toBe("midnight");
    expect(parsePreferences(null, "light").theme).toBe("daylight");
    expect(parsePreferences('{"theme":"ocean"}', "dark").theme).toBe("ocean");
  });

  it("replaces unknown values and drops broken themes", () => {
    const good = {
      id: "custom-1",
      name: "Mine",
      background: "#101010",
      accent: "#ff00ff",
      accent2: "#00ffff",
    };
    const parsed = parsePreferences(
      JSON.stringify({
        theme: "custom-1",
        updateMode: "sometimes",
        showThumbnails: "yes",
        lastUpdateCheck: -5,
        customThemes: [good, { ...good, id: "custom-2", accent: "red; }" }, null],
      }),
      null,
    );
    expect(parsed.customThemes).toEqual([good]);
    expect(parsed.theme).toBe("custom-1");
    expect(parsed.updateMode).toBe("notify");
    expect(parsed.showThumbnails).toBe(true);
    expect(parsed.lastUpdateCheck).toBe(0);
  });

  it("goes back to the system theme when the saved one no longer exists", () => {
    expect(parsePreferences('{"theme":"custom-9"}', "dark").theme).toBe("system");
  });
});

describe("recent files", () => {
  it("puts the newest first without duplicates, up to the limit", () => {
    expect(withRecent(["/a.pdf", "/b.pdf"], ["/b.pdf"])).toEqual(["/b.pdf", "/a.pdf"]);
    const many = Array.from({ length: 20 }, (_, index) => `/${index}.pdf`);
    expect(withRecent([], many)).toHaveLength(MAX_RECENT);
  });

  it("ignores damaged lists", () => {
    expect(parseRecent("nope")).toEqual([]);
    expect(parseRecent('["/a.pdf", 5]')).toEqual(["/a.pdf"]);
  });

  it("names the file and its folder on every system", () => {
    expect(describeRecent("/home/user/Reports/plan.pdf")).toEqual({
      name: "plan.pdf",
      folder: "Reports",
    });
    expect(describeRecent("C:\\Work\\plan.pdf")).toEqual({ name: "plan.pdf", folder: "Work" });
  });
});
