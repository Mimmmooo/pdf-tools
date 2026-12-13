# PDF Studio

Offline-first PDF workspace for Windows, Ubuntu/Linux, and macOS. Built with Tauri 2, React, TypeScript, and Rust.

## Install

Download the installer for your system from the latest
[GitHub Release](https://github.com/Mimmmooo/pdf-tools/releases).

The installers are not code-signed yet:

- **Windows:** if SmartScreen warns, choose **More info → Run anyway**.
- **macOS:** the first time, right-click the app and choose **Open**. If macOS says the app is
  damaged, run `xattr -cr "/Applications/PDF Studio.app"` in Terminal.

## Features

- Open PDFs from the Open dialog, desktop drag-and-drop, or operating-system launch arguments; several at once in tabs.
- Continuous PDF.js viewer with lazy thumbnails, zoom and trackpad pinch zoom, page navigation, text search, selectable text, and password prompts.
- Edit mode: highlight, underline and strikethrough selected text; draw with a pen; add rectangles, ellipses, lines and arrows; add text boxes and sticky notes; replace existing text; select, move and delete items; undo/redo. Annotations are saved as standard PDF annotations that other viewers show and can edit. Replaced text is covered with a white box and redrawn, so the original text is hidden but still in the file (use real redaction, not yet available, for sensitive text). Saved text uses the standard PDF fonts, which cover Western European characters only; other characters are saved as "?".
- Create: blank PDFs, write a document and save it as a PDF, combine PDFs/pictures/Office files, and add page numbers, headers, footers or a watermark.
- Convert screen with one tile per conversion: Word, PowerPoint, Excel, OpenDocument, text and image files to PDF, and PDFs to Word, PowerPoint, Excel, PNG/JPG images, text, Markdown or HTML. The converter is built into every installer, so nothing else needs to be installed.
- Organize pages: reorder by dragging, rotate, delete, extract, split by page ranges, and add pages from other PDFs, with undo/redo.
- Unsaved-change prompts before closing a modified tab or quitting the desktop app.
- Files stay on your device. Edits are only written when you choose **Save as**, and desktop saving uses an atomic write.

See [PROGRESS.md](PROGRESS.md) for shipped details and known limitations, and [ROADMAP.md](ROADMAP.md) for remaining work.

## Development

Requirements: Node.js 22+, Rust stable, and Tauri platform prerequisites.

```bash
npm install
npm run dev
```

Office conversions in development use an installed LibreOffice (or the one at
`PDF_STUDIO_SOFFICE`). To build an installer with LibreOffice inside, run
`scripts/fetch-libreoffice.sh <platform> src-tauri/libreoffice` and add
`--config src-tauri/tauri.libreoffice.conf.json` to the build command.

Run the desktop app with `npm run tauri dev`, or open http://localhost:1420 after
`npm run dev` to try the interface in a normal browser. Build installers with
`npm run tauri -- build`.

## CI runners

Ubuntu and Windows jobs run on GitHub-hosted runners. macOS jobs (CI and the two release `.dmg` files)
run on the owner's Mac through the self-hosted runner **Mimmoos-MacBook-Air** (label
`self-hosted`). That Mac must be awake, online, running the runner service, and have the Xcode
Command Line Tools installed; otherwise macOS jobs wait in the queue until it comes back.
Pull requests from forks never run on the owner's Mac; their macOS job uses a GitHub-hosted
runner instead.

## Automatic development

Automatic development is currently paused. The GitHub Actions Codex workflow has no hourly schedule and can only be started manually from the Actions tab. Do not enable scheduled runs or add an OpenAI API key until automatic development is explicitly resumed.

If resumed later, the setup script can securely add the OpenAI API key as a GitHub repository secret. OpenAI API usage is billed separately from a ChatGPT subscription, and GitHub Actions minutes may also be consumed.

The agent works on branches and opens pull requests. It does not bypass failing CI or force-push to main. GUI behavior and visual polish still require manual testing.
