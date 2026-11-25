# PROGRESS

<!-- Updated automatically by the agent on every commit. Do not delete sections. -->

## Snapshot
- Last updated (UTC): 2026-11-26
- Current phase: Phase 2 (Viewer) + Phase 9 (Release & Updates)
- Overall completion: 10% (5/52 roadmap items)
- Latest release tag: none
- CI status: PR #1, PR #2, and PR #3 passed Ubuntu, Windows, and macOS; all three are merged
- Last merged PR: https://github.com/Mimmmooo/pdf-tools/pull/3 (merge commit 8d8b6bfb50277dda145ae565518013cbf2769045)

## Phase Status
| Phase | Status (not-started / in-progress / done) | Done / Total |
|---|---|---|
| 1 Foundation | in-progress | 4/8 |
| 2 Viewer | in-progress | 1/7 |
| 3 Page Operations | not-started | 0/7 |
| 4 Annotation & Editing | not-started | 0/7 |
| 5 Forms & Signing | not-started | 0/4 |
| 6 Convert | not-started | 0/5 |
| 7 Optimize & Security | not-started | 0/4 |
| 8 OCR | not-started | 0/3 |
| 9 Polish & Hardening | in-progress | 2/7 |

## In Progress (resume here)
- Task: PDF viewer search, local download, and page-management operations
- Branch: autodev/pdfjs-first-page-viewer
- State: The viewer supports page navigation, zoom, rotation, full-document text search with page-result navigation, keyboard shortcuts, lazy-loaded page thumbnails, PDF outline navigation, and selectable page-text extraction/copy. The Updates workspace checks GitHub Releases only on explicit user action, displays update-available confirmation, selects platform installers, records local version changes, and offers older release installers for manual rollback. Tagged release publishing and release history instructions are in place. The modern workspace includes grouped navigation and responsive layouts. Organize Pages supports merging PDFs, extracting pages, deleting pages, reordering pages, and rotating a selected page using pdf-lib. Edit & Annotate supports text watermarks, page numbering, and page text notes. Forms & Signing detects common AcroForm text, checkbox and choice fields, supports batch filling and flattening. Security tools remove the document Info dictionary and XMP metadata, with a clear warning that this is not content redaction. Convert supports PNG/JPEG-to-PDF, PDF text export, and current-page PNG export. Automated tests cover search, page operations, annotations, forms, metadata sanitization and image conversion. Edits remain local and can be downloaded as a copy. Cross-platform CI currently fails before runner steps start and exposes no logs; manual GUI testing is deferred until a laptop is available. The repository is private, so unauthenticated installed clients need a public release feed or secure authenticated distribution service.
- Next concrete step: Validate the viewer and page-operation tests on Ubuntu, Windows, and macOS; then add tool search, Save As/print dialogs, OCR, visible-content redaction, digital certificate signing, PDF/A, operation undo/history, and signed one-click updates with automatic rollback. The current source repo is private, so unauthenticated release checks will need a public release feed or a secure authenticated distribution service.

## Next Up (queue, in order)
1. Add a complete tool search palette and document metadata panel.
2. Complete signed native update installation and safe rollback after the owner creates and securely stores a Tauri updater signing key.
3. Add loading/error and memory cleanup tests; verify large PDFs do not freeze the UI.
4. Add Save As and printing through native OS dialogs.
5. Add split-by-range, page drag-reordering, undo history, and batch operations.
6. Keep automatic hourly development paused unless the owner explicitly resumes it.

## Completed Log (newest first)
- 2026-11-26 Added an Updates workspace: explicit GitHub release check, update-available popup, per-platform installer selection, version history, and previous-version installer links. Added SemVer checks, local upgrade/downgrade recording, release archive documentation, and cross-platform tagged-release publishing workflow. Signed one-click install and automatic rollback remain blocked until a secure Tauri updater signing key is configured.
- 2026-11-26 Merged PR #3 after Ubuntu, Windows, and macOS CI passed; PDF file picker and desktop drop intake are available.
- 2026-11-26 Merged PR #2 after Ubuntu, Windows, and macOS CI passed; theme choice persists and follows the OS preference when unset.
- 2026-11-24 Merged PR #1 after Ubuntu, Windows, and macOS CI passed.
- 2026-11-24 Made Prettier line-ending handling cross-platform.
- 2026-11-24 Added the Windows ICO resource and removed the hourly schedule from the auto-development workflow.

## Known Issues / Blockers
- The latest viewer and update-workspace changes are awaiting cross-platform CI; current GitHub Actions jobs fail before runner steps start, so their logs are unavailable. Manual GUI testing is deferred until a laptop is available.
- Save As dialogs, printing, OCR, visible-content redaction, cryptographic password protection/signatures, and signed one-click updater installation/automatic rollback remain unimplemented.
- Installer cannot be validated until the first release is published.
- Tauri updater signing is intentionally not enabled without a trusted public key and protected private signing key. Current rollback path downloads the chosen previous release installer; the owner must run it.
- GUI behavior still needs owner testing when a laptop is available.

## Owner Action Needed
- Manual GUI testing is deferred until a laptop is available. Automatic development remains paused unless explicitly requested.
