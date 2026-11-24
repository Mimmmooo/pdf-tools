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

The hourly GitHub Actions workflow requires an `OPENAI_API_KEY` repository secret and separately billed API usage. GitHub cron may be delayed. Scheduled workflows in public repositories may be disabled after 60 days without repository activity. Private repositories consume Actions minutes. GUI behavior still requires manual testing.

The project is in Phase 1; features are not yet complete.
