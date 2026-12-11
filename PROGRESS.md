# PROGRESS

<!-- Updated automatically by the agent on every commit. Do not delete sections. -->

## Snapshot
- Last updated (UTC): 2026-12-11
- Current phase: Phase 2 (Viewer) and Phase 3 (Page Operations)
- Latest release tag: none
- CI status: PR #7 (offline split-by-range utility) is open; its latest reported workflow run is still the authority for merge readiness. PR #6 and PR #4 are also open. No branch is merged without all required checks green on its exact head.
- Latest merged foundation: PR #3 (see repository history).

## Current Work
- Task: Make PDF intake MIME validation tolerant of valid MIME syntax while retaining extension checks.
- Branch: autodev/pdf-mime-validation
- State: The intake validator now normalizes MIME type casing, surrounding whitespace, and optional parameters before comparing the media type. Focused tests cover accepted and rejected file/path cases.
- Next: Review CI results for this change, then continue native Save As/print integration after the current page-operation work is settled.

## Roadmap Priorities
1. Complete and validate split-by-range export and its Organize Pages integration.
2. Add native Save As and print dialogs without introducing arbitrary file-size limits.
3. Continue offline OCR, visible-content redaction, and undo/history.
4. Complete release/update history and rollback hardening; public distribution still requires an appropriate public release feed or authenticated distribution design.
5. Keep GUI testing deferred until the owner has a laptop.

## Completed Log (newest first)
- 2026-12-11 Normalize PDF MIME type essence during intake validation and add focused regression tests.
- 2026-12-04 Added tested PDF page-range parsing and compact range formatting as the foundation for split-by-range operations.
- 2026-11-26 Merged PR #2 after Ubuntu, Windows, and macOS CI passed; theme choice now persists and follows the OS preference when unset.
- 2026-11-24 Merged PR #1 after Ubuntu, Windows, and macOS CI passed.

## Known Issues / Blockers
- The source repository is private. Unauthenticated installed clients cannot read private GitHub Releases; no personal access token should be embedded in the app.
- Signed one-click updates require a trusted updater public key and protected signing key.
- GUI behavior still needs owner testing when a laptop is available.
