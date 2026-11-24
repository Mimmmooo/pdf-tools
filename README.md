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

After the foundation PR is merged, enable the hourly GitHub Actions Codex developer from Ubuntu:

```bash
curl -fsSL https://raw.githubusercontent.com/Mimmmooo/pdf-tools/main/scripts/setup-autodev.sh | bash
```

The setup asks for an OpenAI API key without echoing it, saves it as the repository's `OPENAI_API_KEY` secret, enables the workflow, and starts its first run. Each scheduled run uses separately billed OpenAI API usage; a ChatGPT subscription does not include API billing. GitHub cron runs at about hourly intervals and can be delayed. GitHub may disable scheduled workflows in public repositories after 60 days without repository activity. Private repositories consume GitHub Actions minutes. Pause/resume/status commands are printed by the setup script.

The agent works on branches and opens pull requests. It does not bypass failing CI or force-push to main. GUI behavior and visual polish still require manual testing.

## Project status

Phase 1 foundation is in progress. PDF viewing and editing features are not yet available.
