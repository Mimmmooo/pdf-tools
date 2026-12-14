# CLAUDE.md: PDF Studio (Mimmmooo/pdf-tools)

Read this first. It explains what the project is, how it is built, the rules the owner has set,
and where things stand. The more detailed docs are `docs/DEVELOPMENT.md`, `docs/PROGRESS.md`,
`docs/ROADMAP.md`, `docs/USER_MANUAL.md` and `SECURITY.md`.

## What this is

**PDF Studio** is a free, offline desktop PDF app. Users can read, mark up, edit, organize,
create and convert PDFs, and nothing ever leaves their computer.

- Repo: https://github.com/Mimmmooo/pdf-tools (public, MIT). Default branch: `main`.
- Owner: GitHub user **Mimmmooo**. Work and merges are done from this account.
- The owner writes in Banglish. Reply in Bengali, and keep code, commits and docs in English.
- App id `com.pdfstudio.desktop`. The version is kept in three places that must match:
  `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`.

## Owner's rules (do not break these)

1. **Users must never install anything else.** Every feature has to work inside PDF Studio.
   LibreOffice is bundled in the installers for Office conversions.
2. **Build for macOS only until the app is finished.** CI and releases run only on macOS. Windows
   and Ubuntu come back at the end for the final builds. Do not re-add them until the owner asks.
3. **Offline and private.** No network requests, telemetry or cloud services in the app.
4. **Modern, friendly UI.** Light glass theme with motion and transitions (motion respects
   "reduce motion"). Logo: a folded page with a spark. Convert is one button that opens a page
   with every option.
5. **Branch → PR → CI green → merge into `main`.** Never push straight to `main`.
6. Only permissive licences (MIT, Apache-2.0, BSD, ISC, MPL). No GPL/AGPL libraries linked into
   the app. List anything shipped in `THIRD_PARTY_NOTICES.md`.
7. Never commit secrets, `.env` files, certificates or real personal documents. Test files and
   screenshots use made-up content.
8. Unsigned installers are fine for now.
9. Update `docs/PROGRESS.md` in the same PR as each feature.

## Stack

- **Tauri 2** (Rust backend) + **React 18** + **TypeScript** (strict) + **Vite 6** + **Tailwind 3**
  + Radix UI + lucide-react + **Zustand** (state).
- **pdf.js** (`pdfjs-dist` 4) renders PDFs. **pdf-lib** writes and edits them inside a Web Worker
  (`src/workers/pdfOps.worker.ts`, with a fallback on the main thread). `jszip` edits `.docx`.
- **LibreOffice** runs headless from Rust (`src-tauri/src/office.rs`) for Office ⇄ PDF. It runs
  one conversion at a time, with its own profile folder and a 4-minute timeout.
- Tests: **Vitest** (`tests/`). Quality checks: ESLint, Prettier (**pinned to 3.8.1**), rustfmt,
  clippy with `-D warnings`.

## Layout

```
src/
  App.tsx, main.tsx          App shell, entry point
  components/
    viewer/                  PdfViewer, PageView, ViewerToolbar, Thumbnail, SearchBar, OrganizeView
    editor/                  Edit mode: AnnotationLayer, EditToolbar, NoteCard, tools.ts
    convert/                 Convert screen (ConvertPage, convertTools, useTask)
    create/                  Create screen (CreatePage, DocumentEditor = "Write a document")
    HomeScreen, AppHeader, Logo, ErrorBoundary, UnsavedChangesDialog
  hooks/                     usePdfDocument, usePdfOpener, useDocumentActions, useTheme, useUnsavedChangesGuard…
  store/documentStore.ts     Open documents (tabs) and undo/redo history (UNDO_LIMIT = 20)
  lib/                       Logic without UI, unit-tested
    pdf/                     pdfOperations, pdfAnnotations, pdfCreate, pdfFiles, pdfPageRanges
    convert/                 convert, pdfToWord, wordLayout, textLayout, imagesToPdf, pdfExport, docxPageColor, formats
    create/documentHtml.ts   HTML for "Write a document"
    annotations.ts           Edit-mode annotation model and geometry
    textSearch.ts            Search index, matches and highlight boxes
    pageColors.ts            Samples page and text colours for replaced text
    platform.ts              Desktop (Tauri) and browser file access
    pdfOperationsClient.ts   Talks to the worker; pdfOperationTable.ts lists the operations
  workers/pdfOps.worker.ts
src-tauri/src/
  lib.rs                     Commands: read_pdf, write_file (temp file + fsync + atomic rename),
                             read_document, office_status, office_convert; launch arguments
  office.rs                  Bundled/installed LibreOffice runner
  files.rs                   File helpers
src-tauri/tauri.libreoffice.conf.json   Extra config used when bundling LibreOffice
scripts/                     fetch-libreoffice.sh, make-dmg.sh, smoke-test-office.sh, github-release.sh…
tests/                       Vitest tests, one per lib module
docs/                        Manual, roadmap, progress notes, screenshots, logo
```

## Commands

```bash
npm install
npm run tauri dev        # desktop app (Office conversions use an installed LibreOffice or $PDF_STUDIO_SOFFICE)
npm run dev              # browser-only UI at http://localhost:1420 (no Office conversion or writing documents to PDF)
npm test                 # Vitest
npm run lint
npm run format:check     # Prettier 3.8.1 on src/**/*.{ts,tsx}, package.json, vite.config.ts
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
npm run build && npm run tauri -- build
scripts/install-local.sh # build with LibreOffice and install over /Applications/PDF Studio.app
```

Before every push, run the same checks CI runs: fmt, clippy, lint, format:check, test, build.

## CI and releases

- `.github/workflows/ci.yml` runs on pushes to `main` and on PRs. It has one job,
  `quality (macos)`, on the owner's **self-hosted Mac runner "Mimmoos-MacBook-Air"**
  (Apple Silicon, label `self-hosted`). PRs from forks run on `macos-latest` instead, so other
  people's code never runs on the owner's Mac. If the Mac is asleep or offline, jobs wait in
  the queue or fail with "runner lost communication". That is not a code problem.
- `release.yml` runs on tags `v*`. The tag must equal `v` + the version in package.json. It
  builds two `.dmg` files (Apple Silicon `aarch64` and Intel `x64`), each with its own bundled
  LibreOffice, using `scripts/make-dmg.sh` (not Tauri's dmg step, which failed on the ~1 GB
  app). Then it runs the smoke test and uploads the files to the GitHub release.
- `office-bundle-check.yml` builds the bundles without publishing (for `feat/converter**` and
  `fix/mac-release` branches, or when started by hand).
- `autodev.yml` (Codex) is **paused**. Do not schedule it or add API keys.
- Release steps: bump the version in all three files → PR → merge → tag `vX.Y.Z` on `main` and
  create the release.
- The owner uses an M5 (Apple Silicon) Mac and installs the `aarch64` .dmg.

## Current state (2026-12-14)

- `main` = v0.5.0 (+ README/manual docs).
- **PR #29 `feat/text-formatting-search` = v0.6.0**: text formatting in Edit mode, floating
  search (Ctrl/⌘+F), edited text keeps the original colour and font, better PDF to Word, and
  the source tree reorganized into `src/lib/pdf/`. The last commit on it (`868516d`) fixed the
  CI failure. Prettier 3.10.3 had come in without a lockfile and broke `format:check`, so
  Prettier is now pinned to 3.8.1, and CI is now macOS-only. Next step: wait for CI to pass,
  then merge #29, then tag and release v0.6.0.
- Version history: 0.1.x viewer/organize · 0.2.x Edit mode and sticky notes · 0.3.x Convert and
  PDF→Word · 0.4.1 new logo, glass UI, Convert screen · 0.5.0 Create (blank PDF, write a
  document, combine files, page numbers/header/footer/watermark) · 0.6.0 (above).

### Docs that are out of date (fix when you touch them)

- `docs/ROADMAP.md` (Phase 1, Definition of done) and `docs/PROGRESS.md` ("CI must pass on
  Ubuntu, Windows, and macOS", "Ubuntu CI runs the checks") still describe three-OS CI.
  They should say macOS only for now.
- `docs/DEVELOPMENT.md` "CI runners" says Ubuntu checks run on GitHub-hosted runners. They no
  longer do.
- PROGRESS.md mentions `src/pdfCreate.ts`. It is now `src/lib/pdf/pdfCreate.ts`.

## Known limits (from PROGRESS.md)

- "Edit text" only covers the old text. The old text stays in the file underneath, so it is not
  redaction. It works on upright, single-line text only.
- Text added in Edit mode can use any installed font (embedded on save via `@pdf-lib/fontkit`,
  list/read via `src-tauri/src/fonts.rs`). With the standard fonts, and in stamps, Bengali and
  other non-Latin text is saved as "?". Complex-script shaping (Bengali conjuncts) with
  installed fonts has not been verified. "Write a document" goes
  through LibreOffice, so Bengali works there.
- Annotations already in an opened PDF are shown but cannot be edited.
- Saving rebuilds the PDF page by page. Bookmarks and form fields are not kept yet.
- PDF→Word: multi-column pages flow as one column, and rotated text is dropped. PDF→Excel only
  handles simple tables. Scanned PDFs need OCR, which does not exist yet.

## Next work (owner's order, then roadmap)

1. Finish and release v0.6.0 (merge PR #29 after green CI, tag `v0.6.0`).
2. Keep polishing on macOS. The owner wants each update shipped one step at a time.
3. Roadmap items still open: recent files, print, outline/bookmarks, split every N pages or by
   bookmarks, true redaction, metadata editing, forms (fill/create/flatten), signatures,
   compression, password protection, OCR (Tesseract), batch conversion, settings and
   shortcuts, auto-update, English/Bengali localization, large-file performance.
4. When the app is final, bring back Windows (`.msi`/`.exe`) and Ubuntu (`.deb`/AppImage) builds
   from the `release.yml`/`ci.yml` history (v0.3.0 / v0.5.0).
