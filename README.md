# PDF Studio

Offline-first PDF workspace for Windows, Ubuntu/Linux, and macOS. Built with Tauri 2, React, TypeScript, and Rust.

## Install

Download the installer for your system from the latest
[GitHub Release](https://github.com/Mimmmooo/pdf-tools/releases). The repository is private, so
you need to be signed in to GitHub with access to it. On Ubuntu you can also run
`scripts/install.sh` (needs the GitHub CLI, signed in with `gh auth login`).

The installers are not code-signed yet:

- **Windows:** if SmartScreen warns, choose **More info → Run anyway**.
- **macOS:** the first time, right-click the app and choose **Open**. If macOS says the app is
  damaged, run `xattr -cr "/Applications/PDF Studio.app"` in Terminal.

## Features (v0.1.0)

- Open PDFs from the Open dialog, drag-and-drop, or "Open with"; several at once in tabs.
- Fast continuous viewer with thumbnails, zoom, page jump, text search and selectable text.
- Organize pages: reorder by dragging, rotate, delete, extract, split by ranges, add pages from
  other PDFs, with undo/redo.
- Files stay on your device. Edits are only written when you choose **Save as**, and saving
  never leaves a half-written file.

## Development

Requirements: Node.js 22+, Rust stable, and Tauri platform prerequisites.

```bash
npm install
npm run dev
```

Run the desktop app with `npm run tauri dev`, or open http://localhost:1420 after
`npm run dev` to try the interface in a normal browser. Build installers with
`npm run tauri -- build`.

## CI runners

Ubuntu and Windows jobs run on GitHub-hosted runners. macOS jobs (CI and the release `.dmg`)
run on the owner's Mac through the self-hosted runner **Mimmoos-MacBook-Air** (label
`self-hosted`). That Mac must be awake, online, running the runner service, and have the Xcode
Command Line Tools installed; otherwise macOS jobs wait in the queue until it comes back.

## Automatic development

Automatic development is currently paused. The GitHub Actions Codex workflow has no hourly schedule and can only be started manually from the Actions tab. Do not enable scheduled runs or add an OpenAI API key until automatic development is explicitly resumed.

If resumed later, the setup script can securely add the OpenAI API key as a GitHub repository secret. OpenAI API usage is billed separately from a ChatGPT subscription, and GitHub Actions minutes may also be consumed.

The agent works on branches and opens pull requests. It does not bypass failing CI or force-push to main. GUI behavior and visual polish still require manual testing.

## Project status

Working towards v0.1.0: open, view, organize pages, and save. See PROGRESS.md for the
current step.
