// @vitest-environment node
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const SCRIPT = "scripts/update-manifest.mjs";
const run = promisify(execFile);

const mac = (version: string) =>
  ["aarch64", "x64"].flatMap((arch) => [
    `PDF.Studio_${version}_${arch}.pkg`,
    `PDF.Studio_${version}_${arch}.app.tar.gz`,
    `PDF.Studio_${version}_${arch}.app.tar.gz.sig`,
  ]);
const windows = (version: string) => [
  `PDF.Studio_${version}_x64-setup.exe`,
  `PDF.Studio_${version}_x64-setup.exe.sig`,
];

/** A stand-in for GitHub, so that nothing here touches the network. */
const RELEASES: Record<string, string[]> = {
  "v1.0.2": mac("1.0.2"),
  // Made for Windows only; it kept the Mac app of 1.0.0.
  "v1.0.1": [...windows("1.0.1"), ...mac("1.0.0"), "latest.json"],
  "v1.0.0": [...mac("1.0.0"), ...windows("1.0.0")],
  // Unsigned, so never offered.
  "v0.9.0": ["PDF.Studio_0.9.0_amd64.AppImage"],
};

let folder: string;
let server: Server;
let env: NodeJS.ProcessEnv;

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "pdf-studio-release-"));
  const changelog = join(folder, "CHANGELOG.md");
  writeFileSync(
    changelog,
    "# T\n## 1.0.3 [Windows]\n- W3\n## 1.0.2 (2027-01-02) [macOS]\n- M2\n## 1.0.1 [Windows]\n- W1\n## 1.0.0\n- All\n",
  );
  server = createServer((request, response) => {
    const base = `http://localhost:${(server.address() as AddressInfo).port}`;
    if (request.url?.startsWith("/file/")) response.end(`content of ${request.url.slice(6)}`);
    else
      response.end(
        JSON.stringify(
          Object.entries(RELEASES).map(([tag_name, names]) => ({
            tag_name,
            draft: false,
            prerelease: false,
            assets: names.map((name) => ({ name, size: 1, url: `${base}/file/${name}` })),
          })),
        ),
      );
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  env = {
    ...process.env,
    PDF_STUDIO_CHANGELOG: changelog,
    GITHUB_API_URL: `http://localhost:${(server.address() as AddressInfo).port}`,
    GITHUB_TOKEN: "test",
    GITHUB_REPOSITORY: "owner/repo",
  };
});
afterAll(() => {
  server.close();
  rmSync(folder, { recursive: true, force: true });
});

describe("update-manifest.mjs", () => {
  it("says which systems a version is for, and refuses one that is not built", async () => {
    expect((await run("node", [SCRIPT, "systems", "1.0.2"], { env })).stdout.trim()).toBe("macOS");
    await expect(run("node", [SCRIPT, "systems", "1.0.3"], { env })).rejects.toMatchObject({
      stderr: expect.stringContaining("Windows") as string,
    });
  });

  it("keeps the previous app for a system that did not change", async () => {
    const output = join(folder, "offer");
    await run("node", [SCRIPT, "offer", "1.0.2", output], { env });
    const assets = join(output, "assets");
    const read = (name: string) =>
      JSON.parse(readFileSync(join(assets, name), "utf8")) as {
        version: string;
        notes: string;
        platforms: Record<string, { url: string; signature: string }>;
      };

    const macManifest = read("latest-darwin.json");
    expect(macManifest.version).toBe("1.0.2");
    expect(macManifest.notes).toContain("M2");
    expect(macManifest.notes).not.toContain("W1");
    expect(read("latest.json")).toEqual(macManifest);

    // Windows stays at 1.0.1, so nobody there is offered an update.
    const windowsManifest = read("latest-windows.json");
    expect(windowsManifest.version).toBe("1.0.1");
    expect(windowsManifest.notes).toContain("W1");
    expect(windowsManifest.notes).not.toContain("M2");
    expect(windowsManifest.platforms["windows-x86_64"]).toEqual({
      url: "https://github.com/owner/repo/releases/download/v1.0.2/PDF.Studio_1.0.1_x64-setup.exe",
      signature: "content of PDF.Studio_1.0.1_x64-setup.exe.sig",
    });
    expect(readdirSync(assets).filter((name) => name.startsWith("PDF"))).toEqual(windows("1.0.1"));
    expect(existsSync(join(assets, "latest-linux.json"))).toBe(false);

    const release = JSON.parse(readFileSync(join(output, "release.json"), "utf8")) as {
      body: string;
      make_latest: string;
    };
    expect(release.make_latest).toBe("true");
    expect(release.body).toContain("**Windows** (unchanged, still 1.0.1)");
    expect(release.body).toContain("Not available yet: Linux.");
  });
});
