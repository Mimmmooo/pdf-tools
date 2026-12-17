import { beforeEach, describe, expect, it, vi } from "vitest";

const save = vi.hoisted(() => vi.fn());
const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), save }));
vi.mock("@tauri-apps/api/core", () => ({ Channel: class {}, invoke, isTauri: () => true }));
vi.mock("../src/lib/log", () => ({ logInfo: vi.fn(), logError: vi.fn() }));

import { saveBytes, withExtension } from "../src/lib/platform";

const bytes = new Uint8Array([1]);
/** The names of files that are already there. */
let existing: string[];

beforeEach(() => {
  save.mockReset();
  invoke.mockReset();
  existing = [];
  invoke.mockImplementation((command: string, args: { path: string }) =>
    Promise.resolve(command === "file_exists" ? existing.includes(args.path) : undefined),
  );
});
const on = (agent: string) => vi.stubGlobal("navigator", { userAgent: agent, platform: "" });

describe("withExtension", () => {
  it("adds an extension only when none of the allowed ones is there", () => {
    expect(withExtension("/a/report", ["pdf"])).toBe("/a/report.pdf");
    expect(withExtension("/a/report v1.2", ["pdf"])).toBe("/a/report v1.2.pdf");
    expect(withExtension("/a/Report.PDF", ["pdf"])).toBe("/a/Report.PDF");
    expect(withExtension("/a/photo.jpeg", ["jpg", "jpeg"])).toBe("/a/photo.jpeg");
  });
});

describe("saveBytes", () => {
  it("completes the name on Linux, where the dialog does not", async () => {
    on("X11; Linux x86_64");
    save.mockResolvedValueOnce("/a/report");
    expect(await saveBytes(bytes, "x.pdf")).toBe("/a/report.pdf");
    expect(invoke).toHaveBeenCalledWith("write_file", bytes, {
      headers: { "x-path": encodeURIComponent("/a/report.pdf") },
    });
  });

  it("never replaces a file that the dialog did not ask about", async () => {
    on("X11; Linux x86_64");
    existing = ["/a/report.pdf"];
    save.mockResolvedValueOnce("/a/report").mockResolvedValueOnce(null);
    expect(await saveBytes(bytes, "x.pdf")).toBeNull();
    expect(save).toHaveBeenLastCalledWith(
      expect.objectContaining({ defaultPath: "/a/report.pdf" }),
    );
    expect(invoke).not.toHaveBeenCalledWith("write_file", expect.anything(), expect.anything());

    // Confirmed in the second dialog.
    save.mockResolvedValueOnce("/a/report").mockResolvedValueOnce("/a/report.pdf");
    expect(await saveBytes(bytes, "x.pdf")).toBe("/a/report.pdf");
  });

  it("leaves the path alone on macOS and Windows", async () => {
    on("Macintosh; Intel Mac OS X");
    save.mockResolvedValueOnce("/a/report");
    expect(await saveBytes(bytes, "x.pdf")).toBe("/a/report");
  });
});
