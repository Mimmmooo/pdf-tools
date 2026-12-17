# PROGRESS

## Snapshot

- Last updated (UTC): 2026-12-17
- Current app version on `main`: 0.8.0; 0.9.0 is ready to merge
- Plan: ship a focused offline-first desktop PDF workspace before expanding annotation, forms, conversion, optimization, and OCR.
- CI must pass on macOS before any merge. CI and releases are macOS-only until the app is
  finished; Windows and Ubuntu come back for the final builds.

## v0.9.0 Reading views, updates per system

- Book view and full screen (`ViewDock.tsx`, `useFullscreen.ts`), together or alone. Both fit the
  pages to the window until the user zooms; leaving both restores the old zoom.
- One button hides the toolbar and the Edit ribbon; a handle at the top brings them back.
- Smaller search box that closes on a click outside and can be resized.
- The start screen has no header bar, only the theme and help buttons.
- One update manifest per system, and versions for some systems only (see DEVELOPMENT.md).
  Tested against a stand-in for GitHub, not yet with a real Windows or Linux release.

## v0.8.0 Installer options, converter on demand

- `.pkg` installer (`scripts/make-pkg.sh`, `packaging/macos`) with the app, an uninstaller and an
  optional LibreOffice. It replaces the disk images. Files belong to root, so macOS asks for a
  password before the app is deleted; updates keep it that way (`install_protected`).
- LibreOffice moved out of the app bundle, so the app and its updates are about 17 MB. It can be
  added from inside the app (`converter.rs`: pinned version, SHA-256 check, resume, stop).
- Without it, the affected tiles are blurred and offer the installation or a basic conversion
  (`basicOffice.ts`).
- The logo and the Dock icon follow the theme. The Dock icon goes back when the app quits.
- About page with the authors, a suggestion address and a link to star the repository; a one-time
  star request after five starts.
- Not done yet: the same installer options for Windows and Linux.

## Shipped through v0.6.0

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

### v0.6.0 Text formatting, search, better PDF to Word

- **Edit existing text keeps the original's look.** The cover over the old text takes the page's
  own colour (sampled from the rendered page), and the new text uses the original's colour and the
  closest standard font in the same family and style (serif/sans/mono, bold, italic, read from the
  embedded font name). Fixes replaced text on coloured pages, such as slides exported to PDF,
  turning into white boxes in a different font.
- **Text formatting** in Edit mode for added and replaced text: font, size (−/+ and presets up to
  72 pt), bold, italic, underline, strikethrough, alignment, text colour and fill colour. Applies
  live while typing and to a selected text item; Ctrl/⌘ + B/I/U while typing. Saved with the 12
  standard PDF fonts.
- **Search** moved out of the sidebar into a floating button in the top-right corner that fades
  when idle. Ctrl/⌘ + F opens it. Results list every match with page, line and the surrounding
  text; choosing one scrolls to it and highlights it (all matches yellow, the current one
  orange). Enter / Shift + Enter step through matches.
- **PDF to Word** (Editable) keeps the page colour (written into the .docx after LibreOffice),
  coloured boxes behind paragraphs (as shading) and each paragraph's line spacing.
- **Replaced text on slides and designed pages** (follow-up on the same pull request):
  - When the text sits on a gradient or picture, the cover is no longer a flat box: the page
    behind the old text is painted out from the pixels just above and below it and saved as a
    small picture, so the background carries on under the new text.
  - The text colour is read from the darkest letter pixels, not their anti-aliased edges, so
    thin or small text no longer comes out lighter than the original.
  - The new text is stretched or narrowed (70–130 %) to take the same width as the original in
    the PDF's own font, so a replaced word keeps its place on the line.
  - Fonts LibreOffice puts in exported Office files (Carlito, Caladea, Liberation, Aptos and
    other common sans-serif names) are recognised for the closest standard font.
- **More text formatting:** line spacing for text boxes (1.0–3.0), letter spacing (very tight
  to spaced out), change case (UPPERCASE, lowercase, Title Case, Sentence case), more font sizes
  (6–96 pt) and more text colours (grey, white). All are saved into the PDF.
- **PDF to Word** keeps underlined and struck-through text (the thin bars under or through the
  text in the PDF become Word underline and strikethrough), and maps LibreOffice's open fonts
  back to the Office names Word knows (Carlito → Calibri, Liberation Sans → Arial…).
- **Search button** now hides fully (faint) when idle and wakes when the pointer moves or the
  page scrolls; Ctrl/⌘ + F also works while typing text in Edit mode.
- Fixed TypeScript errors that broke `npm run build` (and CI) on this pull request.
- **Installed fonts in Edit mode.** The font menu lists every font installed on the Mac
  (system folders, `~/Library/Fonts`, and Microsoft Office's own fonts when Office is
  installed), next to the three standard PDF fonts. Rust lists them with `ttf-parser`
  (`list_fonts`, reading Mac Roman names of older Apple fonts too) and returns one face as a
  standalone font file (`read_font`, which also splits faces out of `.ttc` collections and only
  reads files inside the font folders). Saving embeds the letters used with
  `@pdf-lib/fontkit` (subset for TrueType fonts); when a font file is missing the text falls
  back to the standard font of its family. "Edit text" picks the PDF's own font when it is
  installed (Georgia, Arial, Times New Roman, Calibri with Office…).
- **Minimize the Edit ribbon:** a small arrow button at its right end folds it to one slim row
  showing the current tool; the choice is remembered.
- ESLint ignores the bundled `src-tauri/libreoffice` folder.

### v0.7.0 Themes, preferences and updates

- **? button** in the header: Themes, Preferences, Check for updates, What's new, Keyboard
  shortcuts and About, in one settings window (`src/components/settings/`). Also ⌘/Ctrl + comma
  and the macOS app menu (Settings…, Check for Updates…).
- **Themes** (`src/lib/theme.ts`): 5 light and 6 dark themes, "Match my computer", and custom
  themes made from three colours with a live preview. All other colours are derived, with text
  contrast checked. `styles.css` uses theme variables everywhere; sticky notes keep their paper
  colours. The sun/moon button switches between the last light and dark themes.
- **Preferences** (`src/store/preferencesStore.ts`, kept in localStorage): opening zoom, page
  thumbnails, reduced motion, recent files. The old theme choice is carried over.
- **Recent files** on the start screen (desktop): last 8 paths, removable, can be turned off.
- **Updates** (`src-tauri/src/updates.rs`, `src/store/updateStore.ts`): checks the latest GitHub
  release at start and every day or week; tell me / download in the background / install on quit
  / off; skip a version; release notes from `CHANGELOG.md`. Downloads are kept in the cache
  folder until installed. Packages are signed and bound to their version. Quitting or
  restarting for an update asks about unsaved changes first.
- The release workflow signs updates and publishes `latest.json` only when both Mac builds are
  uploaded.
- Removed the paused Codex "autodev" workflow, its prompt and its setup script. The development
  server now only listens on this computer.

### v0.6.1 Compact icon buttons

- Toolbars show icons only: the header (Create, Convert, Open), the viewer toolbar (View / Edit /
  Organize pages and Save), Organize's page actions, Back buttons and the Edit ribbon's
  spacing, case and fill controls. Save turns into the accent colour with a dot when there are
  unsaved changes; Organize's select button shows how many pages are selected.
- Every icon control has a name: one app-wide hover tip (`HoverTips`) reads the control's
  `aria-label` (or `data-tip`) and its `data-shortcut`, shows it in a small glass label after a
  short rest (at once when moving along a toolbar), on keyboard focus too, and writes shortcuts
  as ⌘/⇧ on a Mac. Native `title` tooltips on these buttons were removed so two labels never
  show at once.
- Home screen buttons, dialog buttons and form buttons keep their words.

### Repository housekeeping (December 2026)

- `src/` reorganized: PDF writing code moved to `src/lib/pdf/`, `theme.ts` to `src/lib/`, and
  `ErrorBoundary` to `src/components/`. `docs/DEVELOPMENT.md` describes the layout.
- Added `SECURITY.md` (reporting, privacy promises, self-hosted runner safety) and a stricter
  `.gitignore` for secrets and editor files.
- Audit: no secrets, tokens or personal documents in the code or history; screenshots use
  made-up content and carry no metadata. Outstanding owner actions are listed in SECURITY.md.

### v0.2.0 Edit mode

- New **Edit** tab next to View and Organize pages, with tools for highlight, underline,
  strikethrough (on selected text), pen, rectangle, ellipse, line, arrow, text box, sticky note,
  and "Edit text" (click a line of existing text to replace it), plus a Select tool to select,
  move (drag), edit (double-click) and delete (Delete key) items. Colour, stroke width and font
  size are set per tool.
- Annotations stay editable in the app as an overlay and share the existing undo/redo history
  (Ctrl+Z, Ctrl+Shift+Z/Ctrl+Y) with page operations.
- Saving writes them into the saved copy as standard PDF annotations (Highlight, Underline,
  StrikeOut, Ink, Square, Circle, Line, FreeText, Text) with appearance streams, in a worker.
  Switching to Organize pages writes them into the document first (undoable), after which they
  are part of the PDF and no longer movable in Edit mode.
- "Edit text" is overlay-based: the old text is covered with a white box and the new text is
  drawn in a matching standard font (Helvetica, Times or Courier). The old text stays in the
  file underneath and can still be selected or extracted; it is not a redaction. Only upright
  text can be replaced, and replacement text is a single line.
- Saved text uses the standard PDF fonts (WinAnsi), so characters outside Western European
  scripts (for example Bengali) are saved as "?". Embedding a Unicode font is future work.
- Annotations that were already in an opened PDF are displayed but cannot be selected or
  edited yet.

### v0.5.0 Create

- **Create** screen (header button, and on the home screen) with four tools:
  - **Blank PDF**: A4/Letter/Legal/A3/A5, portrait or landscape, 1–500 pages; opens as a new tab.
  - **Write a document**: a word processor (text styles, bold/italic/underline/strikethrough,
    colour, alignment, lists, tables, pictures, lines, page breaks, undo/redo; page size,
    orientation, margins and font). The draft is kept between sessions. Create PDF turns it
    into a PDF with real text through the built-in LibreOffice (so Bengali and other scripts
    work).
  - **Combine files**: PDFs, pictures and Office files, reordered, joined into one PDF.
  - **Page numbers and watermark**: page numbers (6 positions, 5 styles, start number),
    header, footer (`{date}`), diagonal or straight watermark with colour and strength, on
    all or chosen pages. Applied to the open PDF as an undoable change, or to another PDF as a
    new one. Text upright on rotated pages. Standard font: English/Western European letters.
- **Organize → Blank page** inserts an empty page after the selection (or at the end), sized
  like its neighbour.
- New operations in `src/lib/pdf/pdfCreate.ts` (`createBlankPdf`, `insertBlankPages`, `stampPages`),
  run in the worker, with tests.

### v0.4.1 New look and Convert screen

- New logo (a folded page with a spark on an iris tile) for the app icon (`.icns`, `.ico`,
  PNGs) and the header.
- Light glass design: soft iris/violet wash behind translucent header, toolbars, sidebar and
  dialogs; one set of colour tokens for light and dark mode; system font.
- Home screen: a stack of sheets that fans in once and lifts when a file is dragged over.
- **Convert** is now a screen of its own (header button) with a tile for each conversion
  (Word/PowerPoint/Excel/Images/Other files to PDF; PDF to Word/PowerPoint/Excel/images/text).
  Each tile opens a focused workspace with a drop area, the options that matter and one
  button. Files dropped on the window go to the open tool. The open document stays as it
  was (zoom, mode) while Convert is showing.
- Motion: screens fade and rise in, tiles and file rows enter in sequence, dialogs scale in,
  buttons press, the logo's spark twinkles on hover. All of it is turned off when the system
  asks for reduced motion.

### v0.3.1 PDF to Word keeps the formatting

- PDF to Word (and OpenDocument) now rebuilds the document as editable content instead of
  LibreOffice's PDF import, which placed every line in its own text box. Text is read with
  its font, size, bold/italic and colour (colours come from the drawing operations); lines are
  joined into paragraphs (with alignment, indents, spacing and hyphen joins), large or bold
  short lines become headings, bullet glyphs and numbers become real lists, aligned columns
  become tables with their column widths (including header rows), and pictures are cropped
  from the page and placed where they were. Page size, margins and page breaks are kept. The
  result is written as HTML and turned into .docx/.odt by LibreOffice.
- The old behaviour is still available as Layout → "Exact".
- Limits: multi-column pages flow as one column; text over pictures is part of the picture;
  rotated text is left out.

### v0.3.0 Convert

- **Convert** button in the header (and on the home screen) opens a dialog with two directions.
- **To PDF:** Word, PowerPoint, Excel, OpenDocument, RTF, text, HTML, CSV and more are
  converted with LibreOffice; JPG, PNG, WebP, GIF and BMP images are converted in the app
  (page size A4/Letter/Legal/A3/A5 or same as the image, orientation, margin; all images in one
  PDF or one PDF each). Results open as new tabs.
- **PDF to…:** Word (.docx), PowerPoint (.pptx), OpenDocument (.odt) via LibreOffice; Excel
  (.xlsx) by splitting the text into rows and columns, then LibreOffice; PNG/JPG (one image per
  page, 72/150/300 dpi), plain text, Markdown (headings and lists detected from font sizes) and
  HTML in the app. Pending Edit-mode annotations are included.
- LibreOffice runs headless in a separate process (`src-tauri/src/office.rs`), one conversion at
  a time, with its own profile folder and a 4-minute timeout.
- Every installer bundles LibreOffice (`scripts/fetch-libreoffice.sh`): Windows `.msi`/`.exe`,
  both macOS `.dmg` files (separate Apple Silicon and Intel downloads now), the `.deb` and the
  AppImage, so users install nothing else. Only development builds fall back to an installed
  LibreOffice. `scripts/smoke-test-office.sh` checks each installer's LibreOffice, in the
  release workflow and in the "Office bundle check" workflow.
- Limits: PDF to Word/PowerPoint is best effort (text boxes, not reflowing paragraphs); PDF to
  Excel works for simple tables only; scanned PDFs have no text until OCR exists.

### v0.2.2 sticky note redesign

- Notes open as a compact 208 px card beside the icon (flipping left or below near the page
  edge) with six paper colours, Delete and Done buttons in a slim bar, and text that grows
  with its content up to a limit; drag its corner to make it wider. Ctrl/Cmd+Enter saves,
  Escape cancels.
- Hovering a note shows a read-only preview in Edit and View mode; the selected note keeps it.
- New folded-corner note icon, drawn the same way in the app and in saved PDFs.

### v0.2.1 sticky note fixes

- Clicking outside an open sticky note (or text box) now saves it and only closes the editor;
  before, on the desktop webview the click could start a new note and lose the one being typed.
  Saving no longer depends on the editor's blur event.
- The sticky note box can be resized in both directions, and clicking an existing note with the
  Sticky note tool reopens it instead of placing a new one on top.

### v0.1.1 and v0.1.2 reliability

- v0.1.1 fixed desktop drag-to-reorder using pointer events, prefilled the split-range example, and added local error/save logging.
- v0.1.2 added trackpad pinch zoom and a Save / Don't Save / Cancel guard for window close, Cmd+Q, Alt+F4, and dirty-tab close.

### Releases

- Tag-triggered release workflow checks the tag against package.json, runs tests, and builds Linux, Windows, and universal macOS installers.
- Installers are currently unsigned. See README for platform-specific first-launch guidance.
- In-app updates start with 0.7.0: 0.6.1 and older must be updated by hand once.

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

## Release status (December 2026)

- Windows and Linux builds are paused while the app is finished on macOS: releases build only
  the two macOS installers and CI runs only on macOS. Restore the matrix entries from v0.3.0 /
  v0.5.0 to bring them back.
- Since 0.8.0 Macs get a `.pkg` instead of a disk image (see above). `scripts/github-release.sh` creates the release and uploads the files.

## Remaining high-priority work

0. Check installer sizes and Office conversions on all three platforms after the first v0.3.0
   release build.
1. Manually test Edit mode on all three desktop platforms (pen/trackpad input, text selection
   for highlights, saving and reopening in other PDF viewers).

1. Keep the self-hosted Mac runner reachable during CI (prevent sleep while plugged in, or fall
   back to a GitHub-hosted macOS runner when it is offline).
2. Check the first real update on a Mac (0.7.0 to the next version).
3. Add print and outline/bookmark navigation.
4. Extend page splitting to every N pages and bookmarks; add blank-page insertion.
5. Perform physical desktop validation, including large PDFs and native file associations.

## Manual validation still required

- GUI behavior and visual polish have not been tested by a person on all three desktop platforms.
- Large-file performance must be measured on physical hardware; there is no arbitrary application-level file-size cap documented as a supported guarantee.
