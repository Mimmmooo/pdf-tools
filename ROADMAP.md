# PDF Studio Roadmap

Offline-first desktop PDF workspace for Windows, Ubuntu/Linux, and macOS. Follow phases in order; mark items complete only after implementation and tests.

## Operating rules
- Work on branches; commit progress with each change; merge only after required CI passes.
- Stability first. Defer risky features or put them behind flags.
- Never commit secrets. Use GitHub Actions secrets.
- Permissive licenses only (MIT, Apache-2.0, BSD, MPL); no linked GPL/AGPL libraries.
- Heavy work runs in workers/Rust; preserve original files and save atomically.

## Fixed stack
Tauri 2, React 18, TypeScript, Vite, Tailwind, shadcn/ui/Radix, lucide-react, Zustand, pdf.js worker, pdf-lib, Rust commands, optional Tesseract and LibreOffice. Tests: Vitest, Playwright, cargo test. Quality: ESLint, Prettier, rustfmt, clippy.

## Phase 1: Foundation
- [x] Initialize Tauri 2 + React + TypeScript + Vite + Tailwind + shadcn/ui
- [x] Configure ESLint, Prettier, clippy, rustfmt, strict TypeScript
- [x] CI: lint, tests, and builds on Ubuntu, Windows, macOS
- [ ] Release workflow publishes .deb, .AppImage, .msi/.exe, .dmg
- [ ] Ubuntu install script
- [x] App shell: window, theme, empty state, error boundary, local logging
- [x] PROGRESS.md and minimal README
- [ ] Hourly auto-dev workflow and setup script

## Phase 2: Viewer
- [ ] Open PDFs by dialog, drag/drop, CLI argument, file association
- [ ] pdf.js worker rendering with lazy/virtualized pages
- [ ] Thumbnails, outline/bookmarks, page navigation
- [ ] Zoom, fit modes, rotate view, continuous/single-page modes
- [ ] Text selection, copy, search highlights, password prompt
- [ ] Tabs, recent files, print
- [ ] Verify a 500+ page PDF opens without freezing

## Phase 3: Page Operations
- [ ] Merge with drag reorder
- [ ] Split by range, every N pages, and bookmarks
- [ ] Extract, delete, reorder pages
- [ ] Rotate one, selected, or all pages
- [ ] Insert blank pages or pages from another PDF
- [ ] Undo/redo page operations
- [ ] Safe Save/Save As using temporary files and atomic rename

## Phase 4: Annotation & Editing
- [ ] Highlight, underline, strikethrough, sticky notes
- [ ] Pen, shapes, text boxes, arrows
- [ ] Images/stamps, watermark, page numbers, headers/footers
- [ ] True redaction removing underlying content
- [ ] Edit metadata
- [ ] Overlay-based text editing with limitations stated
- [ ] Interoperable PDF annotations

## Phase 5: Forms & Signing
- [ ] Detect/fill AcroForm fields and flatten
- [ ] Create text, checkbox, dropdown fields
- [ ] Draw/type/image signatures and local library
- [ ] Optional PKCS#12 digital signing

## Phase 6: Convert
- [ ] JPG/PNG/WebP/TIFF to PDF
- [ ] PDF to images, text, HTML, Markdown
- [ ] Office to PDF via detected LibreOffice
- [ ] PDF to Word/Excel best effort via LibreOffice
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
- [ ] Profile performance and memory
- [ ] Settings page and shortcut map
- [ ] Tauri auto-update from GitHub Releases
- [ ] English and Bengali localization
- [ ] Crash handling and prefilled GitHub issue reporting
- [ ] Document signing/notarization requirements
- [ ] E2E tests on all three OSes

## Definition of done
Typecheck, lint, unit tests, and all three OS builds pass; invalid inputs fail gracefully; original files are never silently overwritten; output PDFs open in common viewers; tests cover each feature; PROGRESS.md changes in the same commit.
