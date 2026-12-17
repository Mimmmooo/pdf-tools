<div align="center">

<img src="docs/logo.png" width="104" alt="PDF Studio logo">

# PDF Studio

**A free, offline PDF app: read, mark up, organize, create and convert PDFs on your own computer.**

[![Latest release](https://img.shields.io/github/v/release/Mimmmooo/pdf-tools?label=download&color=5b5bf0)](https://github.com/Mimmmooo/pdf-tools/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-8b5cf6)](LICENSE)
![macOS](https://img.shields.io/badge/macOS-Apple%20Silicon%20%7C%20Intel-171933)

[Download](#download) · [User manual](docs/USER_MANUAL.md) · [Report a problem](https://github.com/Mimmmooo/pdf-tools/issues)

<img src="docs/screenshots/edit.webp" alt="PDF Studio editing a report: a highlighted sentence, an underline, a circled number and a sticky note" width="900">

</div>

## What you can do

| Area | What it does |
|---|---|
| **Read** | Open several PDFs in tabs, zoom, search the text, jump between pages with thumbnails, and switch to dark mode. |
| **Edit** | Highlight, underline or strike out text. Draw with a pen, add shapes, arrows, text boxes and sticky notes, or replace existing text. Everything can be undone. |
| **Organize** | Drag pages into a new order. Rotate, delete, extract or split pages, add blank pages, and add pages from other PDFs. |
| **Create** | Start a blank PDF, write a document and save it as a PDF, combine files into one PDF, or add page numbers, a header, a footer or a watermark. |
| **Convert** | Turn Word, PowerPoint, Excel, pictures and other files into PDFs. Turn PDFs into Word, PowerPoint, Excel, images, text, Markdown or a web page. |

**Private by design.** PDF Studio works without an internet connection, and your files never leave your computer. Nothing is uploaded, and there is no account. It only goes online to look for updates, which you can turn off, and to download LibreOffice if you ask for it.

**Make it yours.** Choose from 11 themes or create your own, under the **?** button. The logo and Dock icon change with your theme.

**Install what you need.** The installer includes LibreOffice for Word, PowerPoint and Excel conversion. You can leave it out and add it later with one click; simple conversions work without it.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/home.webp" alt="Start screen"><br><sub>Start screen: open, create or convert</sub></td>
    <td width="50%"><img src="docs/screenshots/viewer-dark.webp" alt="Reading a PDF in dark mode"><br><sub>Reading a PDF in dark mode</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/convert.webp" alt="Convert screen"><br><sub>Every conversion on one screen</sub></td>
    <td><img src="docs/screenshots/organize.webp" alt="Organize pages"><br><sub>Organize pages</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/create.webp" alt="Create screen"><br><sub>Create a new PDF</sub></td>
    <td><img src="docs/screenshots/write.webp" alt="Writing a document"><br><sub>Write a document, then save it as a PDF</sub></td>
  </tr>
</table>

## Download

Get the latest version from the **[Releases page](https://github.com/Mimmmooo/pdf-tools/releases/latest)**, under **Assets**.

| Your computer | File to download |
|---|---|
| Mac with Apple Silicon (M1, M2, M3, M4, M5) | `PDF.Studio_<version>_aarch64.pkg` |
| Mac with an Intel processor | `PDF.Studio_<version>_x64.pkg` |
| Windows and Linux | Coming soon |

Not sure which Mac you have? Open the Apple menu → **About This Mac** and look at **Chip** (Apple M…) or **Processor** (Intel).

### Install on a Mac

1. Open the `.pkg` file. The first time, macOS blocks it because it is not signed with a paid Apple certificate yet: open **System Settings → Privacy & Security**, scroll down and choose **Open Anyway**.
2. Choose what to install. Keep both items ticked for the **full installation**, or untick **Document converter (LibreOffice)** to install only the app and save about 800 MB.
3. Enter your Mac password. PDF Studio goes into **Applications**, where macOS protects it from being deleted by accident.

**Uninstall:** open **Uninstall PDF Studio** in Applications, or use **?** → **Preferences** → **Uninstall…**. You can keep or remove your settings; your PDFs are never touched.

PDF Studio 0.7.0 and newer tell you about new versions and can install them for you (**?** → **Check for updates**). To update from an older version, quit PDF Studio, then open the new `.pkg`.

## Get started

1. **Open a PDF.** Drop it onto the window, or click **Open PDF**.
2. **Make changes.** Switch to **Edit** to mark it up, or **Organize pages** to rearrange it.
3. **Save.** Click the save icon at the top right (Ctrl/⌘ + S). Your original file is never overwritten unless you choose it.

Read the **[User manual](docs/USER_MANUAL.md)** for a guide to every tool and shortcut.

## Build from source

You need Node.js 22 or newer, Rust (stable) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system.

```bash
git clone https://github.com/Mimmmooo/pdf-tools.git
cd pdf-tools
npm install
npm run tauri dev       # run the app
npm test                # run the tests
npm run tauri -- build  # build an installer
```

During development, Word, PowerPoint and Excel conversion uses a LibreOffice installed on your computer, or the one set in `PDF_STUDIO_SOFFICE`. See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for bundling the converter, releases and CI.

## Privacy and security

PDF Studio works offline and your files never leave your computer. It uses the
internet only to check GitHub for updates, which you can turn off, and to download LibreOffice when you ask for it. See [SECURITY.md](SECURITY.md) for details and how to report a security problem.

## Made by

[Selina Akter Mim](https://github.com/Mimmmooo) & [Hasibur Rahman Ayon](https://github.com/hasiiib)

Suggestions are welcome at [hasiibur.rahmaan@gmail.com](mailto:hasiibur.rahmaan@gmail.com). If you like PDF Studio, please give this repository a star. It helps other people find it.

## License

PDF Studio is free and open source under the [MIT License](LICENSE).
It is built on open-source projects, including LibreOffice (MPL-2.0), pdf.js (Apache-2.0), pdf-lib, Tauri and React. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for their licenses.
