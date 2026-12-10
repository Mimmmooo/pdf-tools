# PDF Studio

Offline-first PDF workspace for Windows, Ubuntu/Linux, and macOS. Built with Tauri 2, React, TypeScript, and Rust.

## Development

Requirements: Node.js 22+, Rust stable, and Tauri platform prerequisites.

```bash
npm install
npm run dev
```

Build with `npm run tauri -- build`.

## Automatic development

Automatic development is currently paused. The GitHub Actions Codex workflow has no hourly schedule and can only be started manually from the Actions tab. Do not enable scheduled runs or add an OpenAI API key until automatic development is explicitly resumed.

If resumed later, the setup script can securely add the OpenAI API key as a GitHub repository secret. OpenAI API usage is billed separately from a ChatGPT subscription, and GitHub Actions minutes may also be consumed.

The agent works on branches and opens pull requests. It does not bypass failing CI or force-push to main. GUI behavior and visual polish still require manual testing.

## Project status

Phase 1 foundation is in progress. PDF viewing and editing features are not yet available.

## PDF split utility (in development)

The `src/pdfSplit.ts` module provides an offline, in-memory split operation for the page-management workflow. It accepts one-based selections such as `["1-3", "4, 6-8"]` and returns one standalone PDF byte array for each selection. Page order is preserved and duplicate page numbers within a selection are removed by the shared page-range parser.

The split operation validates empty input and blank selections before creating outputs, validates every requested range against the source document, and processes output documents sequentially to reduce peak temporary memory use. Standard document information metadata (title, author, subject, keywords, creator, producer, and dates) is copied to each output. No file-size limit or remote document processing is introduced.

This is currently a reusable module with automated tests; the Organize Pages interface and native Save As integration are still follow-up work.
