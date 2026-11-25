# PROGRESS

<!-- Updated automatically by the agent on every commit. Do not delete sections. -->

## Snapshot
- Last updated (UTC): 2026-11-26
- Current phase: Phase 2 (Viewer)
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
| 9 Polish & Hardening | not-started | 0/7 |

## In Progress (resume here)
- Task: PDF.js first-page rendering with browser file selection and scoped Tauri desktop file access
- Branch: autodev/pdfjs-first-page-viewer
- State: PDF.js is wired to render page 1 from browser-selected files and native desktop dropped files. Native file access is granted only to PDF paths observed in Tauri's trusted native drop event; the frontend receives read-only file permission. File size is capped at 100 MB. Cross-platform CI and automated checks are pending.
- Next concrete step: Validate PDF.js worker bundling, TypeScript types, Rust filesystem plugin APIs, and all three desktop builds in CI. Then add page navigation and zoom after this foundation passes. Owner GUI testing remains deferred until a laptop is available.

## Next Up (queue, in order)
1. Add PDF page navigation and zoom controls.
2. Add document-level loading/error and memory cleanup tests.
3. Finish and manually validate the app shell.
4. Validate the release workflow and Ubuntu installer with a real release; do not tag until the owner has tested the app.
5. Keep automatic hourly development paused unless the owner explicitly resumes it.

## Completed Log (newest first)
- 2026-11-26 Merged PR #3 after Ubuntu, Windows, and macOS CI passed; PDF file picker and desktop drop intake are available.
- 2026-11-26 Merged PR #2 after Ubuntu, Windows, and macOS CI passed; theme choice persists and follows the OS preference when unset.
- 2026-11-24 Merged PR #1 after Ubuntu, Windows, and macOS CI passed.
- 2026-11-24 Made Prettier line-ending handling cross-platform.
- 2026-11-24 Added the Windows ICO resource and removed the hourly schedule from the auto-development workflow.

## Known Issues / Blockers
- The first-page viewer implementation is not yet CI-validated or manually GUI-tested.
- Page navigation and zoom are not implemented yet.
- Installer cannot be validated until the first release is published.
- GUI behavior still needs owner testing when a laptop is available.

## Owner Action Needed
- Manual GUI testing is deferred until a laptop is available. Automatic development remains paused unless explicitly requested.
