# Development

Notes for people working on PDF Studio itself. Users only need the [README](../README.md) and the [User manual](USER_MANUAL.md).

## Stack

Tauri 2 (Rust) with React 18, TypeScript, Vite and Tailwind. PDFs are rendered with pdf.js and edited with pdf-lib. Office conversions run a headless LibreOffice from Rust (`src-tauri/src/office.rs`).

## Project structure

```
src/
  App.tsx, main.tsx        App shell and entry point
  components/              React UI
    viewer/                Page view, toolbar, thumbnails, contents, links, search, Organize pages
    editor/                Edit mode: annotation layer, tools, text formatting
    convert/, create/      The Convert and Create screens
  hooks/                   React hooks (opening files, document actions, theme…)
  store/                   Zustand store of open documents and their undo history
  lib/                     Logic without UI, unit-tested in tests/
    pdf/                   Writing PDFs with pdf-lib (page edits, annotations, new PDFs)
    convert/               Conversions to and from PDF (Word layout, text, images)
    ocr/                   Reading the text of scanned pages (Tesseract and a PaddleOCR model, in Web Workers)
    math/                  Equations: LaTeX to the outlines that are drawn and saved
    create/                The "Write a document" HTML
    dictionary/            Looking up selected text: word forms, phrases, reading the files
    annotations.ts         Edit-mode annotation model and geometry
    pageObjects.ts         Finds the pictures and drawings a page already has
    pageBackground.ts      What a page looks like without some of its text or pictures
    textSearch.ts          Search index, matches and highlight boxes
    pageColors.ts          Background/text colour sampling for replaced text
    platform.ts            Desktop (Tauri) and browser file access
  workers/                 Web Worker that runs PDF operations off the main thread
public/ocr/                Data for reading pictures: ben (tessdata), Bengali and eng (tessdata_fast), latin (PP-OCRv5)
src-tauri/                 Rust: file access, atomic saves, LibreOffice conversions
src-tauri/dictionary/      The built-in dictionary (made by scripts/build-dictionary.py)
tests/                     Vitest unit tests
scripts/                   Release, LibreOffice and install scripts
packaging/macos/           Mac installer pages and options
docs/                      User manual, these notes and screenshots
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

## Reading scanned pages

`needsRecognition` in `src/lib/ocr/ocr.ts` decides from a page's text, fonts and drawings whether its letters are only pictures or shapes. Those pages are drawn at 250 dpi (finer for fine pictures). In a worker (`prepare.ts`, `prepareWorker.ts`) the picture gets a key from its pixels; if it was read before, in this session or an earlier one (`kept.ts`, the `pdf-studio.reading` database, at most 5000 pages, by a version number that changes with the way of reading), that result is used. Otherwise it is evened out (`evenOut.ts`: shadows, coloured panels, faint ink) and straightened (`deskew.ts`), still in the worker, then read with Tesseract: Bangla pages with the Bengali script data and the ben data, other pages with Bangla and English. `pieces.ts` finds the pieces of text (cells, labels, buttons). On pages that are not Bangla, and for runs of English words on Bangla pages, a second engine reads those pieces: the PP-OCRv5 English recognition model of PaddleOCR (`public/ocr/latin.onnx`, its letters in `latin.txt`), run with ONNX Runtime Web in up to two workers (`latin.ts`, `latinWorker.ts`). `mergeReadings` in `ocrLines.ts` puts the readings together word by word: the dictionary decides first, then how sure each engine is; for numbers the second engine decides. Where the second engine cannot run (WebAssembly SIMD or module workers missing), Tesseract reads alone. Everything is loaded from the app itself; the content security policy allows WebAssembly for it.

## The dictionary

`src-tauri/dictionary` holds an English and a Bangla word list as gzip blocks with an index. Looking up a word reads only its block (`src-tauri/src/dictionary.rs`, `src/lib/dictionary/entries.ts`), so the size of the dictionary does not slow the app down. `lookup.ts` tries the whole selection first, then its base forms, and otherwise takes it apart into phrases and words.

The files are committed. To make them again from newer sources, follow the steps at the top of `scripts/build-dictionary.py`; the downloads and the translations stay outside the repository. `wordKey` in `wordForms.ts` and `word_key` in the script must stay the same.

## Opening PDFs from the system

`bundle.fileAssociations` in `tauri.conf.json` tells macOS and Linux that the app opens PDFs. On Windows `src-tauri/windows/installer-hooks.nsh` registers it instead, because Tauri's own association would take over `.pdf` without asking. `src-tauri/src/opened.rs` collects the files (command line, a second start, Finder) until the page takes them with `take_opened_pdfs`.

## The app icon

The page draws the icon in the theme's colours and `src-tauri/src/app_icon.rs` shows it. On a Mac `setApplicationIconImage` only lasts while the app runs, so the app also gives its own bundle a custom icon (`NSWorkspace.setIcon`), as Finder's Get Info window does. The installer makes `root` the owner of the app; `ALLOW_ICON` adds the two rights that this needs and no others. They are given by `packaging/macos/scripts/postinstall`, by every update installed from inside 0.14 or newer, and by **Themes → Allow…** after an update from an older version.

## Printing

Macs print the PDF itself with PDFKit (`src-tauri/src/print.rs`). On Windows and Linux `src/lib/printPdf.ts` draws the pages as pictures into `.print-sheets`, which the `@media print` rules in `styles.css` show instead of the app, and opens the system's print window.

## The document converter

`src-tauri/src/office.rs` looks for LibreOffice in this order:

1. `PDF_STUDIO_SOFFICE`
2. inside the app (a `libreoffice` resource folder; no current package has one)
3. `/Library/Application Support/PDF Studio/converter` (the Mac installer)
4. the app's data folder, where `converter.rs` puts a copy downloaded from inside the app
5. an installed LibreOffice

`src-tauri/converter.json` pins the version, sizes and SHA-256 values. The app and `scripts/fetch-libreoffice.sh` both use it, so change them together when moving to a newer LibreOffice.

Without LibreOffice the app offers the basic conversions in `src/lib/convert/basicOffice.ts`.

To test an installation inside the app with the real package of your system: `PDF_STUDIO_TEST_PACKAGE=<LibreOffice .dmg, .msi or _deb.tar.gz> cargo test -- --ignored` in `src-tauri`. The **Office bundle check** workflow does this on Ubuntu and Windows; start it by hand after changing `converter.rs` or `converter.json`.

## The Mac installer

```bash
scripts/install-local.sh            # build and install everything on this Mac
scripts/install-local.sh --choose   # build, then open the installer to pick the options
```

`scripts/make-pkg.sh` makes the `.pkg` from `packaging/macos`: a required part (the app) and an optional one (LibreOffice). Everything is owned by `root`, which is why macOS asks for a password before the app can be deleted; `updates.rs` keeps it that way when it installs an update. Versions up to 0.12 also installed **Uninstall PDF Studio**; the installer (`packaging/macos/scripts/preinstall`), an update from inside the app and the first start of a newer version (`uninstall.rs`) remove it.

## The Windows and Linux packages

```bash
npm run tauri -- build --bundles nsis           # on Windows: -setup.exe
npm run tauri -- build --bundles deb,appimage   # on Ubuntu
```

They leave LibreOffice out, so downloads and updates stay small; the app adds it when asked (`converter.rs`): on Linux it unpacks the official `.deb` files with `dpkg-deb`, on Windows the `.msi` with `msiexec /a`, both into the app's data folder and without administrator rights. `src-tauri/tauri.linux.conf.json` is merged in on Linux only and makes the `.deb` depend on `curl`, which does the download.

The Windows installer is per user. **Preferences → Uninstall…** starts the `uninstall.exe` it puts next to the app.

Linux packages need at least the Ubuntu version they were built on, now 24.04. Programs outside the app are started with `system::command`, which keeps the AppImage's own libraries away from them and stops Windows from showing a console window.

## Releases

1. Bump the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`, add a section for it at the top of [CHANGELOG.md](../CHANGELOG.md), and merge into `main`.
2. Push a tag named `vX.Y.Z` on `main`.
3. The **Release** workflow builds the two Mac `.pkg` installers (Apple Silicon and Intel) with a signed update and a converter smoke test for each, the Windows `-setup.exe`, and the Linux `.deb` and `.AppImage`, and uploads them. The Windows and Linux files are their own signed updates. It fails if the tag does not match the app version or the changelog has no section for it.
4. Its last job uploads the update manifests and marks the release as the latest one. From then on installed apps offer the update.

### A version for some systems only

Name the systems in the heading in `CHANGELOG.md`:

```markdown
## 0.9.1 (2026-12-20) [Windows]
```

Only those systems are built. For the others, the last job copies the installers and signed updates of their previous version into the new release. So the latest release always holds the app for every system, and only the users of the named systems are offered an update. Without brackets, the version is for every system that the workflow builds (`BUILT` in `scripts/update-manifest.mjs`). A named system that is not built stops the release.

### App updates

Installed apps read the manifest of their own system, `latest-darwin.json`, `latest-windows.json` or `latest-linux.json`, from the latest GitHub release (0.7.0 and 0.8.0, only made for Macs, read `latest.json`, a copy of the Mac one) (`src-tauri/src/updates.rs`, `src/store/updateStore.ts`). `CHANGELOG.md` is the single source for the What's new page, the update pop-up and the release text, so keep its format: `## x.y.z (date)` with optional systems in brackets, followed by `- ` items.

Updates are signed. The public key is in `src-tauri/tauri.conf.json`; the private key is the repository secret `TAURI_SIGNING_PRIVATE_KEY`. **Keep a backup of the private key:** without it, installed apps can never accept another update and everyone has to reinstall by hand. Never commit it. Local builds do not need it; only `src-tauri/tauri.updater.conf.json`, which the release workflow adds, creates signed updates.

To pause a system, take it out of `BUILT` in `scripts/update-manifest.mjs`.

## CI runners

CI runs on Ubuntu, Windows and macOS. The Ubuntu and Windows jobs use GitHub's own runners (`ubuntu-24.04`, `windows-2025`). macOS jobs (CI and the release installers) run on the owner's Mac through a self-hosted runner (label `self-hosted`). That Mac must be awake, online, running the runner service, and have the Xcode Command Line Tools installed; otherwise macOS jobs wait in the queue. Pull requests from forks never run on the owner's Mac.

## Security

See [SECURITY.md](../SECURITY.md) for how to report problems, the privacy promises the app
makes, and the settings that keep the self-hosted Mac runner safe on a public repository.

## Licences

New dependencies must use a permissive licence (MIT, Apache-2.0, BSD, ISC or MPL). Add anything shipped inside the app to [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).
