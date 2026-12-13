# PROGRESS

## Snapshot

- Last updated (UTC): 2026-12-13
- Current app version on `main`: 0.1.2 (latest published release: v0.1.1 pre-release)
- Plan: ship a focused offline-first desktop PDF workspace before expanding annotation, forms, conversion, optimization, and OCR.
- CI must pass on Ubuntu, Windows, and macOS before any merge.

## Shipped through v0.1.2

### Foundation and file access

- Native Open/Save dialogs through `tauri-plugin-dialog`; browser fallback keeps `npm run dev` usable.
- Rust `read_pdf` validates the PDF extension and `%PDF-` header. `write_file` uses a temporary file, fsync, and atomic rename.
- Native launch arguments support opening PDFs via the operating system.
- Zustand document store supports multiple documents in tabs; re-opening a file switches to its tab.
- Desktop drag-and-drop loads dropped PDFs.

### Viewer

- pdf.js renders pages continuously and keeps canvases near the viewport to limit memory use on long documents.
- Selectable text layer, lazy thumbnails, full-document search with page links.
- Page number navigation, previous/next, zoom presets and shortcuts, fit width, rotate view.
- Password-protected PDFs prompt in-app; passwords are not stored.

### Page operations

- Organize mode supports page selection, drag-to-reorder, rotate, delete, extract, split by page ranges, and adding pages from other PDFs.
- pdf-lib work runs in a Web Worker with a main-thread fallback.
- Undo/redo retains the latest 20 versions; Ctrl+Z, Ctrl+Shift+Z/Ctrl+Y, and Ctrl+S are supported.
- Unsaved indicators and confirmation before closing a dirty tab.
- Save As is atomic on desktop. Edited PDFs are rebuilt page by page; bookmarks and fillable form fields are not preserved yet.

### v0.1.1 and v0.1.2 reliability

- v0.1.1 fixed desktop drag-to-reorder using pointer events, prefilled the split-range example, and added local error/save logging.
- v0.1.2 added trackpad pinch zoom and a Save / Don't Save / Cancel guard for window close, Cmd+Q, Alt+F4, and dirty-tab close.

### Releases

- Tag-triggered release workflow checks the tag against package.json, runs tests, and builds Linux, Windows, and universal macOS installers.
- Installers are currently unsigned. See README for platform-specific first-launch guidance.
- In-app update checking, release history, and rollback are not implemented.

## CI status observed 2026-12-13

- The v0.1.2 pull request (#17) passed on Ubuntu, Windows, and macOS before it was merged.
- The follow-up run on `main` (commit `1f212cf`, run
  [49020830290](https://github.com/Mimmmooo/pdf-tools/actions/runs/49020830290)) passed on
  Ubuntu and Windows. Its macOS job failed with GitHub's message "The self-hosted runner lost
  communication with the server": the owner's Mac went to sleep or offline during the run. This
  is a runner availability problem, not a code or test failure. Re-run the job once the Mac is
  awake to record a green result.
- macOS jobs queue (and can look stuck "in progress") whenever the self-hosted Mac is asleep or
  offline.

## Remaining high-priority work

1. Keep the self-hosted Mac runner reachable during CI (prevent sleep while plugged in, or fall
   back to a GitHub-hosted macOS runner when it is offline).
2. Implement a signed, integrity-checked GitHub Releases update flow with safe rollback and a persistent release history.
3. Add print, recent files, and outline/bookmark navigation.
4. Extend page splitting to every N pages and bookmarks; add blank-page insertion.
5. Perform physical desktop validation, including large PDFs and native file associations.

## Manual validation still required

- GUI behavior and visual polish have not been tested by a person on all three desktop platforms.
- Large-file performance must be measured on physical hardware; there is no arbitrary application-level file-size cap documented as a supported guarantee.
