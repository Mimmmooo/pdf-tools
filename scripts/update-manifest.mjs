#!/usr/bin/env node
// Release notes, and the update manifests that installed apps look for. A version can be made for
// some systems only: "## 0.9.1 (2026-12-20) [Windows]" in CHANGELOG.md. The other systems then
// keep their previous version in the new release, and their users are not offered an update.
//
//   node scripts/update-manifest.mjs systems <version>
//       Print the systems this version has to be built for.
//   node scripts/update-manifest.mjs notes <version>
//       Print the text of the GitHub release.
//   node scripts/update-manifest.mjs offer <version> <folder>
//       Prepare the release v<version> for the updater, from the files uploaded to it:
//       <folder>/assets/latest-<system>.json  one manifest for each system
//       <folder>/assets/*                     installers kept from an older release
//       <folder>/release.json                 the final text, and "this is the latest release"
//       Needs GITHUB_TOKEN and GITHUB_REPOSITORY.
import { createWriteStream, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

/** Systems that the release workflow builds. Take one out to pause it. */
const BUILT = ["macOS", "Windows", "Linux"];

/** Versions whose notes go into a manifest, for users who skipped a few updates. */
const NOTES_VERSIONS = 10;

/**
 * For each system: the updater's name for it, its release files, the updater platforms of each
 * signed file, and the platforms without which nobody may be offered the version.
 */
const SYSTEMS = {
  macOS: {
    target: "darwin",
    files: /\.(pkg|app\.tar\.gz)$/,
    signed: [
      [/_aarch64\.app\.tar\.gz$/, ["darwin-aarch64"]],
      [/_x64\.app\.tar\.gz$/, ["darwin-x86_64"]],
    ],
    required: ["darwin-aarch64", "darwin-x86_64"],
    help: "open `aarch64.pkg` (Apple Silicon, M1 and newer) or `x64.pkg` (Intel) and follow the steps. macOS blocks it the first time, because it is not signed with an Apple certificate yet: open **System Settings → Privacy & Security**, scroll down and choose **Open Anyway**. Untick the document converter to install only the app. To remove the app, move it to the Trash.",
  },
  Windows: {
    target: "windows",
    files: /\.(exe|msi)$/,
    signed: [
      [/_x64-setup\.exe$/, ["windows-x86_64-nsis", "windows-x86_64"]],
      [/_x64_[\w-]+\.msi$/, ["windows-x86_64-msi"]],
    ],
    required: ["windows-x86_64"],
    help: "run `x64-setup.exe`; no administrator is needed. Windows may warn about it the first time, because it is not signed with a paid certificate yet: choose **More info → Run anyway**. Add the document converter (LibreOffice) later with one click from the Convert screen.",
  },
  Linux: {
    target: "linux",
    files: /\.(AppImage|deb|rpm)$/,
    signed: [
      [/_amd64\.AppImage$/, ["linux-x86_64-appimage", "linux-x86_64"]],
      [/_amd64\.deb$/, ["linux-x86_64-deb"]],
    ],
    required: ["linux-x86_64"],
    help: "on Ubuntu 24.04 or newer, install `amd64.deb` (`sudo apt install ./PDF.Studio_*_amd64.deb`), or make `amd64.AppImage` executable and run it without installing. Add the document converter (LibreOffice) later with one click from the Convert screen.",
  },
};
const NAMES = Object.keys(SYSTEMS);

const fail = (message) => {
  console.error(message);
  process.exit(1);
};

const [command, version, output] = process.argv.slice(2);
const USAGE = "Usage: update-manifest.mjs systems|notes <x.y.z> | offer <x.y.z> <folder>";
if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) fail(USAGE);

const changelog = process.env.PDF_STUDIO_CHANGELOG ?? new URL("../CHANGELOG.md", import.meta.url);
const sections = readFileSync(changelog, "utf8")
  .split(/^(?=## )/m)
  .slice(1)
  .map((text) => {
    const heading = text.split("\n", 1)[0];
    const named = /\[([^\]]+)\]\s*$/.exec(heading)?.[1].split(",");
    const systems = named?.map((name) => {
      const known = NAMES.find((system) => system.toLowerCase() === name.trim().toLowerCase());
      return known ?? fail(`CHANGELOG.md: unknown system "${name.trim()}" in "${heading}".`);
    });
    return { text, version: heading.split(/\s+/)[1], systems };
  });
const section = sections.find((item) => item.version === version);
if (!section) fail(`CHANGELOG.md has no "## ${version}" section.`);

const notBuilt = section.systems?.filter((system) => !BUILT.includes(system)) ?? [];
if (notBuilt.length > 0) {
  fail(
    `Version ${version} is for ${notBuilt.join(", ")}, which the release workflow does not build.`,
  );
}
const systems = section.systems ?? BUILT;

/** The release text. `versions` has the version of each system in the release. */
const releaseText = (versions) => {
  const lines = NAMES.filter((name) => versions[name]).map((name) => {
    const old = versions[name] === version ? "" : ` (unchanged, still ${versions[name]})`;
    return `- **${name}**${old}: ${SYSTEMS[name].help}`;
  });
  const missing = NAMES.filter((name) => !versions[name]);
  if (missing.length > 0) lines.push("", `Not available yet: ${missing.join(", ")}.`);
  return [
    section.text.replace(/^## .*\n+/, "### What's new\n\n").trim(),
    `### Download\n\n${lines.join("\n")}`,
    "The `.app.tar.gz` and `latest-*.json` files are used by the app's own updater.",
  ].join("\n\n");
};

const newestFirst = (a, b) => {
  const [left, right] = [a, b].map((value) => value.split(".").map(Number));
  return right[0] - left[0] || right[1] - left[1] || right[2] - left[2];
};

async function offer() {
  const { GITHUB_TOKEN, GITHUB_REPOSITORY } = process.env;
  const api = process.env.GITHUB_API_URL ?? "https://api.github.com";
  if (!GITHUB_TOKEN || !GITHUB_REPOSITORY) fail("GITHUB_TOKEN and GITHUB_REPOSITORY are needed.");
  const request = async (url, accept = "application/octet-stream") => {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: accept },
    });
    if (!response.ok) fail(`${url} answered ${response.status}`);
    return response;
  };
  const releases = await (
    await request(
      `${api}/repos/${GITHUB_REPOSITORY}/releases?per_page=100`,
      "application/vnd.github+json",
    )
  ).json();
  const current = releases.find(({ tag_name }) => tag_name === `v${version}`);
  if (!current) fail(`There is no release v${version}.`);
  const older = releases
    .filter(({ tag_name, draft, prerelease }) => {
      const valid = /^v\d+\.\d+\.\d+$/.test(tag_name) && !draft && !prerelease;
      return valid && newestFirst(tag_name.slice(1), version) > 0;
    })
    .sort((a, b) => newestFirst(a.tag_name.slice(1), b.tag_name.slice(1)));

  /**
   * A system's signed updates in a release, with their signatures, or the platforms that are
   * missing. A signature comes from the `.sig` file the build uploaded, which is removed once the
   * release is offered, or else from the release's own update manifest.
   */
  const updatesIn = async (release, system) => {
    let manifest;
    const fromManifest = async (asset) => {
      if (manifest === undefined) {
        const file = release.assets.find(({ name }) => name === `latest-${system.target}.json`);
        manifest = file ? await (await request(file.url)).json() : null;
      }
      const entry = Object.values(manifest?.platforms ?? {}).find(({ url }) =>
        url.endsWith(`/${asset.name}`),
      );
      return entry?.signature;
    };
    const updates = [];
    for (const asset of release.assets) {
      const keys = system.signed.find(([pattern]) => pattern.test(asset.name))?.[1];
      if (!keys) continue;
      const file = release.assets.find(({ name }) => name === `${asset.name}.sig`);
      const signature = file
        ? (await (await request(file.url)).text()).trim()
        : await fromManifest(asset);
      if (signature) updates.push({ asset, keys, signature });
    }
    const found = updates.flatMap(({ keys }) => keys);
    return { updates, missing: system.required.filter((key) => !found.includes(key)) };
  };

  const assets = join(output, "assets");
  mkdirSync(assets, { recursive: true });
  const versions = {};
  for (const name of NAMES) {
    const system = SYSTEMS[name];
    let release = current;
    if (systems.includes(name)) {
      const { missing } = await updatesIn(current, system);
      if (missing.length > 0) fail(`The release has no signed update for: ${missing.join(", ")}`);
      versions[name] = version;
    } else {
      // Every release holds the app for every system, so this one keeps the previous files.
      release = undefined;
      for (const item of older) {
        if ((await updatesIn(item, system)).missing.length === 0) {
          release = item;
          break;
        }
      }
      if (!release) {
        console.log(`${name}: no version yet`);
        continue;
      }
      for (const asset of release.assets) {
        // The signatures go into the manifest; only the apps themselves are kept.
        if (!system.files.test(asset.name)) continue;
        const there = current.assets.find((item) => item.name === asset.name);
        if (there?.size === asset.size) continue;
        const { body } = await request(asset.url);
        await pipeline(Readable.fromWeb(body), createWriteStream(join(assets, asset.name)));
      }
    }

    const { updates } = await updatesIn(release, system);
    // The files say which version they are; their release may itself have kept older ones.
    versions[name] ??= /_(\d+\.\d+\.\d+)_/.exec(updates[0].asset.name)?.[1];
    if (!versions[name]) fail(`${updates[0].asset.name} has no version in its name.`);
    const platforms = {};
    for (const { asset, keys, signature } of updates) {
      const url = `https://github.com/${GITHUB_REPOSITORY}/releases/download/v${version}/${asset.name}`;
      for (const key of keys) platforms[key] = { url, signature };
    }
    const notes = sections
      .filter((item) => newestFirst(versions[name], item.version) >= 0)
      .filter((item) => !item.systems || item.systems.includes(name))
      .slice(0, NOTES_VERSIONS)
      .map(({ text }) => text)
      .join("")
      .trim();
    const manifest = {
      version: versions[name],
      notes,
      pub_date: new Date().toISOString(),
      platforms,
    };
    const json = `${JSON.stringify(manifest, null, 2)}\n`;
    writeFileSync(join(assets, `latest-${system.target}.json`), json);
    console.log(`${name}: ${versions[name]} (${Object.keys(platforms).join(", ")})`);
  }
  writeFileSync(
    join(output, "release.json"),
    JSON.stringify({ body: releaseText(versions), make_latest: "true" }),
  );
}

if (command === "systems") console.log(systems.join(" "));
else if (command === "notes") {
  console.log(releaseText(Object.fromEntries(systems.map((name) => [name, version]))));
} else if (command === "offer" && output) await offer();
else fail(USAGE);
