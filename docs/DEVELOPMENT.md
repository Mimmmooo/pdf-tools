# Development

Notes for people working on PDF Studio itself. Users only need the [README](../README.md) and the [User manual](USER_MANUAL.md).

## Stack

Tauri 2 (Rust) with React 18, TypeScript, Vite and Tailwind. PDFs are rendered with pdf.js and edited with pdf-lib. Office conversions run a bundled, headless LibreOffice from Rust (`src-tauri/src/office.rs`).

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

## The bundled converter

Office conversions in development use an installed LibreOffice, or the one at `PDF_STUDIO_SOFFICE`. To build an installer with LibreOffice inside:

```bash
scripts/fetch-libreoffice.sh <platform> src-tauri/libreoffice
npm run tauri -- build --config src-tauri/tauri.libreoffice.conf.json
```

`<platform>` is one of `macos-aarch64`, `macos-x86_64`, `windows-x86_64` or `linux-x86_64`. The script downloads the official build, checks its SHA-256, and slims it. `scripts/smoke-test-office.sh` converts a few sample files with the bundled copy.

## Releases

1. Bump the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`, and merge it into `main`.
2. Create a tag and GitHub release named `vX.Y.Z` on `main`.
3. The **Release** workflow builds the two Mac `.dmg` files (Apple Silicon and Intel), runs the converter smoke test, and uploads them to the release. It fails if the tag does not match the app version.

Windows and Linux release builds are paused until the Mac version is final. They can be restored from the `release.yml` history at v0.3.0.

## CI runners

CI runs only on macOS for now (no Ubuntu or Windows jobs). macOS jobs (CI and the release `.dmg` files) run on the owner's Mac through the self-hosted runner **Mimmoos-MacBook-Air** (label `self-hosted`). That Mac must be awake, online, running the runner service, and have the Xcode Command Line Tools installed; otherwise macOS jobs wait in the queue. Pull requests from forks never run on the owner's Mac.

## Automatic development

The Codex workflow (`.github/workflows/autodev.yml`) is paused: it has no schedule and can only be started by hand. Do not enable scheduled runs or add an OpenAI API key until it is explicitly resumed. Its task list lives in [ROADMAP.md](ROADMAP.md) and [PROGRESS.md](PROGRESS.md).

## Security

See [SECURITY.md](../SECURITY.md) for how to report problems, the privacy promises the app
makes, and the settings that keep the self-hosted Mac runner safe on a public repository.

## Licences

New dependencies must use a permissive licence (MIT, Apache-2.0, BSD, ISC or MPL). Add anything shipped inside the app to [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).
