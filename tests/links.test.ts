import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LINKS, webAddress } from "../src/lib/links";

describe("links", () => {
  it("are the same in the page and in the desktop app", () => {
    const rust = readFileSync("src-tauri/src/links.rs", "utf8");
    const table = rust.slice(rust.indexOf("const LINKS"), rust.indexOf("];"));
    const pairs = [...table.matchAll(/\(\s*"([^"]+)",\s*"([^"]+)",?\s*\)/g)];
    expect(Object.fromEntries(pairs.map(([, name, address]) => [name, address]))).toEqual(LINKS);
  });

  it("in a PDF only lead to web pages and e-mail", () => {
    expect(webAddress("https://example.com/a b?q=ক")).toBe(
      "https://example.com/a%20b?q=%E0%A6%95",
    );
    expect(webAddress("mailto:someone@example.com")).toBe("mailto:someone@example.com");
    for (const address of ["file:///etc/passwd", "javascript:alert(1)", "-a Calculator", ""]) {
      expect(webAddress(address)).toBeNull();
    }
  });
});
