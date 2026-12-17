# PDF Studio Roadmap

Offline-first desktop PDF workspace for Windows, Ubuntu/Linux, and macOS. Status below is audited against the shipped v0.1.2 code and workflows on 2026-12-13. Check an item only when implemented; distinguish shipped work from remaining validation.

## Operating rules

- Work on branches; commit progress with each change; merge only after required CI passes.
- Stability first. Defer risky features or put them behind flags.
- Never commit secrets. Use GitHub Actions secrets.
- Permissive licenses only (MIT, Apache-2.0, BSD, MPL); no linked GPL/AGPL libraries.
- Heavy work runs in workers/Rust; preserve original files and save atomically.

## Fixed stack

Tauri 2, React 18, TypeScript, Vite, Tailwind, Radix, lucide-react, Zustand, pdf.js worker, pdf-lib, Rust commands. Tests: Vitest and cargo test. Quality: ESLint, Prettier, rustfmt, clippy.

## Phase 1: Foundation

- [x] Initialize Tauri 2 + React + TypeScript + Vite + Tailwind + Radix
- [x] Configure ESLint, Prettier, clippy, rustfmt, strict TypeScript
- [x] CI: lint, tests, and builds on macOS only for now (on the owner's self-hosted Mac, which needs to be awake and online); Ubuntu and Windows return for the final builds
- [x] Release workflow builds .deb, AppImage, .msi/.exe, and universal macOS .dmg from version-matched tags
- [ ] Ubuntu install script
- [x] App shell: window, theme, empty state, error boundary, local logging
- [x] README, user manual (docs/USER_MANUAL.md), docs/PROGRESS.md and licence files

## Phase 2: Viewer

- [x] Open PDFs by dialog, drag/drop, and CLI launch arguments (native command exists; verify OS file-association registration separately)
- [x] pdf.js worker rendering with lazy/virtualized pages
- [x] Thumbnails and page navigation
- [ ] Outline/bookmarks navigation
- [x] Zoom, fit width, rotate view, continuous viewing
- [x] Book view (two pages side by side) and full screen
- [x] Text selection, copy, search and password prompt
- [x] Tabs
- [x] Recent files
- [ ] Print
- [ ] Verify a 500+ page PDF opens without freezing on physical desktop hardware

## Phase 3: Page Operations

- [x] Merge with drag reorder
- [x] Split by explicit page ranges
- [ ] Split every N pages and by bookmarks
- [x] Extract, delete, reorder pages
- [x] Rotate one, selected, or all pages
- [x] Insert blank pages
- [x] Insert pages from another PDF
- [x] Undo/redo page operations
- [x] Safe Save/Save As using temporary files and atomic rename

## Phase 4: Annotation & Editing

- [x] Highlight, underline, strikethrough, sticky notes
- [x] Pen, shapes, text boxes, arrows
- [x] Watermark, page numbers, headers/footers (image stamps not yet)
- [ ] True redaction removing underlying content
- [ ] Edit metadata
- [x] Overlay-based text editing with limitations stated (covers the old text; does not remove it)
- [x] Interoperable PDF annotations (written with appearance streams; editing annotations that were already in a file is not supported yet)

## Phase 5: Forms & Signing

- [ ] Detect/fill AcroForm fields and flatten
- [ ] Create text, checkbox, dropdown fields
- [ ] Draw/type/image signatures and local library
- [ ] Optional PKCS#12 digital signing

## Phase 6: Convert

- [x] JPG/PNG/WebP/GIF/BMP to PDF (TIFF not yet)
- [x] PDF to images, text, HTML, Markdown
- [x] Office to PDF via LibreOffice (bundled in releases, detected otherwise)
- [x] PDF to Word/PowerPoint/Excel best effort via LibreOffice
- [ ] Batch conversion with progress

## Phase 7: Optimize & Security

- [ ] Compression presets
- [ ] AES-256 password protection/removal and permissions
- [ ] Best-effort repair, PDF/A, linearization
- [ ] Sanitize/remove metadata

## Phase 8: OCR

- [ ] Tesseract OCR to searchable PDF with language selection
- [ ] Progress, cancellation, per-page results
- [ ] Detect scanned pages automatically

## Phase 9: Polish & Hardening

- [ ] Profile performance and memory on representative large files
- [x] Settings page, themes (built-in and custom) and shortcut list (shortcuts cannot be changed yet)
- [x] Tauri auto-update from GitHub Releases, with signature and version verification; the old app is kept if installing fails
- [x] Release history and update controls (going back to an older version is not supported)
- [x] Mac installer with options, an uninstaller, and LibreOffice on demand
- [ ] The same installer options for Windows and Linux
- [ ] English and Bengali localization
- [ ] Crash handling and prefilled GitHub issue reporting
- [ ] Document signing/notarization requirements
- [ ] E2E tests on all three OSes

## Definition of done

Typecheck, lint, unit tests, and the macOS build pass (all three OS builds once Windows and Ubuntu return); invalid inputs fail gracefully; original files are never silently overwritten; output PDFs open in common viewers; tests cover each feature; PROGRESS.md changes in the same commit.
