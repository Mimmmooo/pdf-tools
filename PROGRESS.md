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
- State: PDF.js viewer supports page navigation, zoom and rotation. The app shell has been redesigned with a grouped sidebar, workspace navigation, quick-tool cards, document toolbar, responsive layout, dark/light appearance and local/offline status. Tool destinations are labelled as in-progress until their functionality is implemented. Cross-platform CI is validating the latest changes; manual GUI testing is deferred until a laptop is available.
- Next concrete step: Get the viewer and controls through all three CI jobs, then add document search, text selection/copy, thumbnails, outline navigation, and robust loading/cancellation tests.

## Next Up (queue, in order)
1. Add functional tool search, document search, text selection/copy, thumbnails, and outline navigation.
2. Add loading/error and memory cleanup tests; verify large PDFs do not freeze the UI.
3. Add Save As and printing through native OS dialogs.
4. Begin page operations: merge, split, extract, reorder, rotate, and delete.
5. Keep automatic hourly development paused unless the owner explicitly resumes it.

## Completed Log (newest first)
- 2026-11-26 Merged PR #3 after Ubuntu, Windows, and macOS CI passed; PDF file picker and desktop drop intake are available.
- 2026-11-26 Merged PR #2 after Ubuntu, Windows, and macOS CI passed; theme choice persists and follows the OS preference when unset.
- 2026-11-24 Merged PR #1 after Ubuntu, Windows, and macOS CI passed.
- 2026-11-24 Made Prettier line-ending handling cross-platform.
- 2026-11-24 Added the Windows ICO resource and removed the hourly schedule from the auto-development workflow.

## Known Issues / Blockers
- The viewer and page controls are not yet CI-validated or manually GUI-tested.
- Search, thumbnails, outline navigation, Save As, and printing remain unimplemented.
- Installer cannot be validated until the first release is published.
- GUI behavior still needs owner testing when a laptop is available.

## Owner Action Needed
- Manual GUI testing is deferred until a laptop is available. Automatic development remains paused unless explicitly requested.
