# PROGRESS

## Snapshot

- Last updated (UTC): 2026-12-12
- Plan: ship a focused v0.1.0 (open, view, organize pages, save) before the wider ROADMAP.
- CI must pass on Ubuntu, Windows, and macOS before any merge.

## v0.1.0 plan

| Step | Scope                                                                 | Status      |
| ---- | --------------------------------------------------------------------- | ----------- |
| 1    | Foundation: native open/save, atomic writes, document store, tabs     | done        |
| 2    | Viewer: pdf.js rendering, lazy pages, thumbnails, zoom, search        | done        |
| 3    | Page operations: merge, split, extract, delete, rotate, reorder, undo | done        |
| 4    | Release v0.1.0 installers for Windows, Linux, macOS                   | in progress |

## Step 1 details

- Rust commands: `read_pdf` (validates the `.pdf` extension and `%PDF-` header),
  `write_file` (temporary file + fsync + rename, so a failed save never corrupts the target),
  `launch_pdf_paths` (files passed via "Open with").
- Native Open/Save dialogs through `tauri-plugin-dialog`; browser fallback uses a file input
  and downloads, so `npm run dev` works in a normal browser for quick UI testing.
- Zustand document store with multiple open documents (tabs); re-opening a file switches to it.
- Desktop drag-and-drop now actually loads the dropped PDF.

## Step 2 details

- pdf.js (legacy build, for older system webviews) renders pages in a continuous view.
  Only pages within ~1500px of the viewport keep a canvas, so long documents stay light.
- Selectable text layer, lazy thumbnails, full-document search with page links.
- Toolbar: page number box, previous/next, zoom presets, Ctrl +/-/0, fit width, rotate view.
- Password-protected PDFs ask for the password in the app; it is never stored.

## Step 3 details

- "Organize pages" mode: page grid with click / Shift-click selection and drag-to-reorder.
- Rotate, delete, extract (saved as a new file), split by ranges (`1-3; 4-6`), and add pages
  from other PDFs. Edits run in a background worker so large files do not freeze the window.
- Undo/redo (Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y) keeps the last 20 versions in memory.
- Nothing touches the disk until "Save as" (Ctrl+S); the desktop save is atomic. Tabs show
  a dot for unsaved changes and closing one asks first.
- Edited PDFs are rebuilt page by page, so removed content really leaves the file. Trade-off:
  bookmarks and fillable form fields are not carried over yet.

## Testing without a laptop

Steps 2 and 3 were exercised in headless Chromium with generated PDFs (open, 600-page
document, zoom, page jump, search, select, delete, rotate, undo/redo, drag, extract, split,
add PDFs, save) with no console errors.

## v0.1.1 fixes (from first desktop testing)

- Drag-to-reorder now uses pointer events. The desktop window takes over native drag-and-drop
  (for dropping files), so HTML drag events never reached the page on macOS.
- The split box starts filled with a two-part split; before, the example looked like a value
  but the box was empty, so "Split and save" stayed disabled.
- Uncaught errors, PDF worker problems and each save step are written to the app log
  (macOS: ~/Library/Logs/com.pdfstudio.desktop/pdf-studio.log).

## v0.1.2

- Pinch to zoom with two fingers on a trackpad (and Ctrl + mouse wheel), centred on the
  pointer. The page grows live during the gesture and is redrawn sharply when it pauses.
- "Save changes?" before quitting (window close, Cmd+Q, Alt+F4) or closing a tab with unsaved
  changes: Save / Don't Save / Cancel. On macOS, Quit now closes the window first so the app
  can ask.

## Superseded work

Open autodev PRs #4, #6, #7, #8 are closed in favour of this plan. Their tested utilities
(page operations, split by range, search, MIME normalization) are reused in Steps 1–3.

## Known limits

- GUI has not been tested by a person yet; use `npm run dev` in a browser to try it.
- Installers are not code-signed; README explains how to open them on Windows and macOS.
