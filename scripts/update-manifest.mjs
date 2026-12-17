#!/usr/bin/env node
// Release notes and the update manifest (latest.json) that installed apps look for.
//
//   node scripts/update-manifest.mjs notes <version>
//       Print the CHANGELOG.md section of a version (for the GitHub release text).
//   node scripts/update-manifest.mjs manifest <version> <output file>
//       Build latest.json from the .sig files of the GitHub release v<version>.
//       Needs GITHUB_TOKEN and GITHUB_REPOSITORY.
import { readFileSync, writeFileSync } from "node:fs";

/** Versions whose notes go into latest.json, for users who skipped a few updates. */
const NOTES_VERSIONS = 10;

/** Updater platform keys for each kind of signed file. Windows and Linux are ready for later. */
const PLATFORMS = [
  [/_aarch64\.app\.tar\.gz$/, ["darwin-aarch64"]],
  [/_x64\.app\.tar\.gz$/, ["darwin-x86_64"]],
  [/_x64-setup\.exe$/, ["windows-x86_64-nsis", "windows-x86_64"]],
  [/_x64_[\w-]+\.msi$/, ["windows-x86_64-msi"]],
  [/_amd64\.AppImage$/, ["linux-x86_64-appimage", "linux-x86_64"]],
  [/_amd64\.deb$/, ["linux-x86_64-deb"]],
];
/** A release without these must not be offered to anyone. */
const REQUIRED = ["darwin-aarch64", "darwin-x86_64"];

const fail = (message) => {
  console.error(message);
  process.exit(1);
};

const [command, version, output] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(version ?? ""))
  fail("Usage: update-manifest.mjs notes|manifest <x.y.z>");

const sections = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8")
  .split(/^(?=## )/m)
  .slice(1);
const start = sections.findIndex((section) => section.split(/\s+/)[1] === version);
if (start === -1) fail(`CHANGELOG.md has no "## ${version}" section.`);

if (command === "notes") {
  console.log(sections[start].replace(/^## .*\n+/, "### What's new\n\n").trim());
} else if (command === "manifest" && output) {
  const { GITHUB_TOKEN, GITHUB_REPOSITORY } = process.env;
  if (!GITHUB_TOKEN || !GITHUB_REPOSITORY) fail("GITHUB_TOKEN and GITHUB_REPOSITORY are needed.");
  const request = async (url, accept) => {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: accept },
    });
    if (!response.ok) fail(`${url} answered ${response.status}`);
    return response;
  };
  const release = await (
    await request(
      `https://api.github.com/repos/${GITHUB_REPOSITORY}/releases/tags/v${version}`,
      "application/vnd.github+json",
    )
  ).json();

  const platforms = {};
  for (const asset of release.assets) {
    const keys = PLATFORMS.find(([pattern]) => pattern.test(asset.name))?.[1];
    const signature = release.assets.find(({ name }) => name === `${asset.name}.sig`);
    if (!keys || !signature) continue;
    const text = await (await request(signature.url, "application/octet-stream")).text();
    for (const key of keys) {
      platforms[key] = { url: asset.browser_download_url, signature: text.trim() };
    }
  }
  const missing = REQUIRED.filter((key) => !platforms[key]);
  if (missing.length > 0) fail(`The release has no signed update for: ${missing.join(", ")}`);

  const manifest = {
    version,
    notes: sections
      .slice(start, start + NOTES_VERSIONS)
      .join("")
      .trim(),
    pub_date: new Date().toISOString(),
    platforms,
  };
  writeFileSync(output, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`${output}: ${Object.keys(platforms).join(", ")}`);
} else {
  fail("Usage: update-manifest.mjs notes <x.y.z> | manifest <x.y.z> <output file>");
}
