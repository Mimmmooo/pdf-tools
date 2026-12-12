# PROGRESS

## Snapshot

- Last updated (UTC): 2026-12-12
- Plan: ship a focused v0.1.0 (open, view, organize pages, save) before the wider ROADMAP.
- CI must pass on Ubuntu, Windows, and macOS before any merge.

## v0.1.0 plan

| Step | Scope                                                                 | Status      |
| ---- | --------------------------------------------------------------------- | ----------- |
| 1    | Foundation: native open/save, atomic writes, document store, tabs     | done        |
| 2    | Viewer: pdf.js rendering, lazy pages, thumbnails, zoom, search        | in review   |
| 3    | Page operations: merge, split, extract, delete, rotate, reorder, undo | not started |
| 4    | Release v0.1.0 installers for Windows, Linux, macOS                   | not started |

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

## Superseded work

Open autodev PRs #4, #6, #7, #8 are closed in favour of this plan. Their tested utilities
(page operations, split by range, search, MIME normalization) are reused in Steps 1–3.

## Known limits

- GUI has not been tested by a person yet; use `npm run dev` in a browser to try it.
- Release installers have not been produced yet (Step 4).
