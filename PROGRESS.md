# PROGRESS

<!-- Updated automatically by the agent on every commit. Do not delete sections. -->

## Snapshot
- Last updated (UTC): 2026-12-05
- Current phase: Phase 2 (Viewer) and Phase 3 (Page Operations)
- Overall completion: 10% (6/52 roadmap items)
- Latest release tag: none
- CI status: PRs #1, #2, #3, and #5 merged after all three platform checks passed on their exact heads. PR #4 remains open; its latest run (47340590434) failed the Prettier check on Ubuntu, Windows, and macOS.
- Last merged PR: https://github.com/Mimmmooo/pdf-tools/pull/5 (merge commit d25ce36618a841fb467085bd0e9dd8b59fe194f9)

## Phase Status
| Phase | Status (not-started / in-progress / done) | Done / Total |
|---|---|---|
| 1 Foundation | in-progress | 4/8 |
| 2 Viewer | in-progress | 1/7 |
| 3 Page Operations | in-progress | 2/7 |
| 4 Annotation & Editing | not-started | 0/7 |
| 5 Forms & Signing | not-started | 0/4 |
| 6 Convert | not-started | 0/5 |
| 7 Optimize & Security | not-started | 0/4 |
| 8 OCR | not-started | 0/3 |
| 9 Polish & Hardening | not-started | 0/7 |

## In Progress (resume here)
- Task: Integrate page-range selection into PDF split/export workflows
- Branch: main (PR #5 merged)
- State: The reusable one-based page-range parser and compact formatter are merged. It preserves input order, removes duplicates, and rejects malformed, reversed, zero, and out-of-range selections. Unit tests passed on Ubuntu, Windows, and macOS in CI run 47338682108. Split-by-range UI/export is not yet implemented.
- Next concrete step: Add split-by-range export UI and separate output files. Independently repair PR #4 formatting before further viewer integration.

## Next Up (queue, in order)
1. Integrate page-range parsing into split/extract UI and add separate output files.
2. Fix Prettier formatting in PR #4 and rerun all three OS checks.
3. Add native Save As and print dialogs.
4. Add offline OCR, visible-content redaction, and undo history.
5. Keep GUI testing deferred until the owner has a laptop.

## Completed Log (newest first)
- 2026-12-05 Merged PR #5 after Ubuntu, Windows, and macOS CI passed on exact head f2d6967; added tested page-range parsing and compact range formatting as the foundation for split-by-range operations.
- 2026-11-26 Merged PR #2 after Ubuntu, Windows, and macOS CI passed; theme choice now persists and follows the OS preference when unset.
- 2026-11-24 Merged PR #1 after Ubuntu, Windows, and macOS CI passed.
- 2026-11-24 Made Prettier line-ending handling cross-platform.
- 2026-11-24 Added the Windows ICO resource and removed the hourly schedule from the auto-development workflow.

## Known Issues / Blockers
- PR #4 latest head a073c96c27ed4053701e803a6beef10d4e72b068: CI run 47340590434 failed on all three platforms solely at `npm run format:check`. Log confirms nine files need Prettier formatting: App.tsx, pdfAnnotations.ts, pdfConvert.ts, pdfFiles.ts, pdfForms.ts, pdfOperations.ts, pdfSearch.ts, pdfSecurity.ts, and updateManager.ts. Rust fmt, Clippy, and lint passed; tests/build/package were skipped after format failure. No merge until all three platforms pass on the exact head.
- Formatter execution blocker: this run's available execution environment has no working npm registry/DNS access, and the repository connector can edit files but cannot execute Prettier. CI's existing workflow has no dispatch trigger; adding one only on an unmerged feature branch would not make it dispatchable. Do not weaken or bypass the formatting gate.
- Installer cannot be validated until the first release is published.
- GUI behavior still needs owner testing when a laptop is available.

## Owner Action Needed
- Manual GUI testing is deferred until a laptop is available. Automatic development remains paused unless explicitly requested.
