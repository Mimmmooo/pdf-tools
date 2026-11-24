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
