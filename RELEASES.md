# PDF Studio release archive

Every stable release is published as a GitHub Release with its own immutable version tag and platform installers. The Updates page reads this archive only when the user explicitly checks for updates.

## Release process

1. Finish the release candidate and pass CI on Ubuntu, Windows, and macOS.
2. Update the version in `package.json` and `src-tauri/tauri.conf.json` to the same SemVer value.
3. Merge the release-ready changes into `main`.
4. Create and push an annotated tag matching that version, for example `v0.2.0`.
5. The `Release` workflow builds Linux, Windows, and macOS installers and attaches them to that GitHub Release.
6. Never overwrite or reuse a published version tag. Publish a new version for every update.

## Update and rollback behavior

- The Updates page checks the GitHub Releases API only after the user presses **Check updates**.
- Each published release remains available in the release archive.
- Users can download the current release or a previous release installer for rollback.
- The app records version changes locally when it next starts, including downgrades.
- Signed, silent in-app installation and automatic rollback are a separate phase: Tauri requires an updater signing key. Keep the private key outside the repository and store it only as a protected GitHub Actions secret. Do not ship an unsigned or placeholder updater key.

## Distribution access\n\nThe repository is currently private. Unauthenticated installed clients cannot read private GitHub Releases. Do not embed a personal access token in the application. Before distributing update checks to other users, publish a public read-only release feed / public signed assets or implement a proper authenticated distribution service.\n\n## Offline guarantee

PDF processing does not use the network. The only outbound request in the update UI is the explicit GitHub Releases check initiated by the user. Installer downloads happen only after the user chooses a release.
