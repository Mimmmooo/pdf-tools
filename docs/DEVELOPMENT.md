# Development

Notes for people working on PDF Studio itself. Users only need the [README](../README.md) and the [User manual](USER_MANUAL.md).

## Stack

Tauri 2 (Rust) with React 18, TypeScript, Vite and Tailwind. PDFs are rendered with pdf.js and edited with pdf-lib. Office conversions run a headless LibreOffice from Rust (`src-tauri/src/office.rs`).

## Project structure

```
src/
  App.tsx, main.tsx        App shell and entry point
  components/              React UI
    viewer/                Page view, toolbar, thumbnails, search, Organize pages
    editor/                Edit mode: annotation layer, tools, text formatting
    convert/, create/      The Convert and Create screens
  hooks/                   React hooks (opening files, document actions, theme…)
  store/                   Zustand store of open documents and their undo history
  lib/                     Logic without UI, unit-tested in tests/
    pdf/                   Writing PDFs with pdf-lib (page edits, annotations, new PDFs)
    convert/               Conversions to and from PDF (Word layout, text, images)
    create/                The "Write a document" HTML
    annotations.ts         Edit-mode annotation model and geometry
    textSearch.ts          Search index, matches and highlight boxes
    pageColors.ts          Background/text colour sampling for replaced text
    platform.ts            Desktop (Tauri) and browser file access
  workers/                 Web Worker that runs PDF operations off the main thread
src-tauri/                 Rust: file access, atomic saves, LibreOffice conversions
tests/                     Vitest unit tests
scripts/                   Release, LibreOffice and install scripts
packaging/macos/           Mac installer pages and options, and the uninstaller
docs/                      User manual, roadmap, progress notes and screenshots
```

## Run and test

```bash
npm install
npm run tauri dev     # desktop app
npm run dev           # interface only, in a browser at http://localhost:1420
npm test              # unit tests (Vitest)
npm run lint
npm run format:check
```

In the browser-only mode, Office conversions and writing documents to PDF are unavailable, because they need the desktop app.

## The document converter

`src-tauri/src/office.rs` looks for LibreOffice in this order:

1. `PDF_STUDIO_SOFFICE`
2. inside the app (`libreoffice` resources; Windows and Linux packages)
3. `/Library/Application Support/PDF Studio/converter` (the Mac installer)
4. the app's data folder, where `converter.rs` puts a copy downloaded from inside the app
5. an installed LibreOffice

`src-tauri/converter.json` pins the version, sizes and SHA-256 values. The app and `scripts/fetch-libreoffice.sh` both use it, so change them together when moving to a newer LibreOffice.

Without LibreOffice the app offers the basic conversions in `src/lib/convert/basicOffice.ts`.

To test an installation inside the app with the real package: `PDF_STUDIO_TEST_PACKAGE=<LibreOffice .dmg> cargo test -- --ignored` in `src-tauri`.

## The Mac installer

```bash
scripts/install-local.sh            # build and install everything on this Mac
scripts/install-local.sh --choose   # build, then open the installer to pick the options
```

`scripts/make-pkg.sh` makes the `.pkg` from `packaging/macos`: a required part (the app and **Uninstall PDF Studio**) and an optional one (LibreOffice). Everything is owned by `root`, which is why macOS asks for a password before the app can be deleted; `updates.rs` keeps it that way when it installs an update. `packaging/macos/uninstall.applescript` is both the uninstaller app and what **Preferences → Uninstall…** runs.

On Windows and Linux, LibreOffice still ships inside the app (`--config src-tauri/tauri.libreoffice.conf.json`). The options, the uninstaller and adding LibreOffice later are only made for Macs so far.

## Releases

1. Bump the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`, add a section for it at the top of [CHANGELOG.md](../CHANGELOG.md), and merge into `main`.
2. Push a tag named `vX.Y.Z` on `main`.
3. The **Release** workflow builds the two Mac `.pkg` installers (Apple Silicon and Intel) and a signed update for each, runs the converter smoke test, and uploads them. It fails if the tag does not match the app version or the changelog has no section for it.
4. Its last job uploads the update manifests and marks the release as the latest one. From then on installed apps offer the update.

### A version for some systems only

Name the systems in the heading in `CHANGELOG.md`:

```markdown
## 0.9.1 (2026-12-20) [Windows]
```

Only those systems are built. For the others, the last job copies the installers and signed updates of their previous version into the new release. So the latest release always holds the app for every system, and only the users of the named systems are offered an update. Without brackets, the version is for every system that the workflow builds (`BUILT` in `scripts/update-manifest.mjs`, now only macOS). A named system that is not built stops the release.

### App updates

Installed apps read the manifest of their own system, `latest-darwin.json`, `latest-windows.json` or `latest-linux.json`, from the latest GitHub release (0.7.0 and 0.8.0, only made for Macs, read `latest.json`, a copy of the Mac one) (`src-tauri/src/updates.rs`, `src/store/updateStore.ts`). `CHANGELOG.md` is the single source for the What's new page, the update pop-up and the release text, so keep its format: `## x.y.z (date)` with optional systems in brackets, followed by `- ` items.

Updates are signed. The public key is in `src-tauri/tauri.conf.json`; the private key is the repository secret `TAURI_SIGNING_PRIVATE_KEY`. **Keep a backup of the private key:** without it, installed apps can never accept another update and everyone has to reinstall by hand. Never commit it. Local builds do not need it; only `src-tauri/tauri.updater.conf.json`, which the release workflow adds, creates signed updates.

`scripts/update-manifest.mjs` already knows the Windows (`.exe`, `.msi`) and Linux (`.AppImage`, `.deb`) file names. When those builds return, add `--config src-tauri/tauri.updater.conf.json` and the signing secret to their jobs upload the `.sig` files, and add the system to `BUILT` in that script.

Windows and Linux release builds are paused until the Mac version is final. They can be restored from the `release.yml` history at v0.3.0.

## CI runners

CI runs only on macOS for now (no Ubuntu or Windows jobs). macOS jobs (CI and the release installers) run on the owner's Mac through a self-hosted runner (label `self-hosted`). That Mac must be awake, online, running the runner service, and have the Xcode Command Line Tools installed; otherwise macOS jobs wait in the queue. Pull requests from forks never run on the owner's Mac.

## Security

See [SECURITY.md](../SECURITY.md) for how to report problems, the privacy promises the app
makes, and the settings that keep the self-hosted Mac runner safe on a public repository.

## Licences

New dependencies must use a permissive licence (MIT, Apache-2.0, BSD, ISC or MPL). Add anything shipped inside the app to [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).
