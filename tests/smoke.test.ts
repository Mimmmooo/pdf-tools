import { describe, expect, it } from "vitest";
import { getInitialDarkMode } from "../src/theme";

describe("getInitialDarkMode", () => {
  it("uses the saved dark preference", () => {
    expect(getInitialDarkMode("dark", false)).toBe(true);
  });

  it("uses the saved light preference", () => {
    expect(getInitialDarkMode("light", true)).toBe(false);
  });

  it("follows the system preference when no choice is saved", () => {
    expect(getInitialDarkMode(null, true)).toBe(true);
    expect(getInitialDarkMode(null, false)).toBe(false);
  });

  it("ignores an unknown saved preference", () => {
    expect(getInitialDarkMode("unknown", true)).toBe(true);
  });
});
