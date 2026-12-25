<div align="center">

<img src="docs/logo.png" width="96" alt="PDF Studio logo">

# PDF Studio

**A free, offline PDF editor for Windows, Mac and Linux, with Bangla and English OCR.**<br>
Read, edit, scan, compress, organize, create and convert PDFs, on your own computer. A private alternative to Adobe Acrobat.

বাংলা ও ইংরেজি লেখা পড়তে, খুঁজতে ও বদলাতে পারে এমন ফ্রি পিডিএফ অ্যাপ। কোনো ফাইল ইন্টারনেটে যায় না।

[![Download for Windows](https://img.shields.io/badge/Download-Windows-5b5bf0?style=for-the-badge)](https://github.com/Mimmmooo/pdf-tools/releases/latest)
[![Download for Mac](https://img.shields.io/badge/Download-Mac-5b5bf0?style=for-the-badge)](https://github.com/Mimmmooo/pdf-tools/releases/latest)
[![Download for Linux](https://img.shields.io/badge/Download-Linux-5b5bf0?style=for-the-badge)](https://github.com/Mimmmooo/pdf-tools/releases/latest)

[![Latest version](https://img.shields.io/github/v/release/Mimmmooo/pdf-tools?label=version&color=171933)](https://github.com/Mimmmooo/pdf-tools/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-8b5cf6)](LICENSE)

[Install](#install) · [First steps](#first-steps) · [User manual](docs/USER_MANUAL.md) · [Report a problem](https://github.com/Mimmmooo/pdf-tools/issues)

<img src="docs/screenshots/edit.webp" alt="PDF Studio editing a report: a highlighted sentence, an underline, a circled number and an equation" width="860">

</div>

## What you can do

| | |
|---|---|
| **Read** | Tabs, contents list, links, search, thumbnails, book view, full screen, printing and dark mode |
| **Look up** | Select a word or phrase to see its meaning in Bangla or English, offline |
| **Edit** | Move or remove any text, picture or drawing on the page, highlight, draw and erase, insert and resize pictures, add equations, shapes, text and notes, or replace existing text, in English, Bangla and more |
| **Fonts** | 135 built-in families, with matches for the Word fonts and Bangla fonts, and all 2,000 Google Docs fonts to add |
| **Organize** | Reorder, rotate, delete, extract and split pages, or add pages from other PDFs |
| **Create** | Blank PDFs, written documents, combined files, page numbers and watermarks |
| **Convert** | Word, PowerPoint, Excel and pictures to PDF, and PDFs back to Word, PowerPoint, images or text |
| **Scan** | Photos of pages become clean scans: the page is cut out of the desk, straightened and its shadows removed, in colour, grey or black and white |
| **Compress** | Make a PDF smaller for e-mail or an upload form, in three strengths, with text and links untouched |
| **Text in pictures** | Select, copy, search, edit or convert the text of scans, photos and screenshots, in Bangla and English, on your computer |

Your files never leave your computer: no account, no uploads. There are 11 themes, and you can make your own.

## Install

Open the **[latest release](https://github.com/Mimmmooo/pdf-tools/releases/latest)** and download the file for your computer from **Assets**:

| Your computer | Download the file ending in |
|---|---|
| **Windows** 10 or 11 | [`x64-setup.exe`](https://github.com/Mimmmooo/pdf-tools/releases/latest) |
| **Mac** with Apple Silicon (M1 or newer) | [`aarch64.pkg`](https://github.com/Mimmmooo/pdf-tools/releases/latest) |
| **Mac** with an Intel processor | [`x64.pkg`](https://github.com/Mimmmooo/pdf-tools/releases/latest) |
| **Ubuntu** 24.04 or newer, Debian 13 | [`amd64.deb`](https://github.com/Mimmmooo/pdf-tools/releases/latest) |
| **Other Linux** | [`amd64.AppImage`](https://github.com/Mimmmooo/pdf-tools/releases/latest) |

Then open the file and follow the steps. The installers are not signed with a paid certificate yet, so the first time:

- **Windows** shows a warning: choose **More info → Run anyway**.
- **Mac** blocks the file: go to **System Settings → Privacy & Security** and choose **Open Anyway**. Untick **Document converter (LibreOffice)** to save about 800 MB.
- **Ubuntu**: double-click the `.deb`, or run `sudo apt install ./PDF.Studio_*_amd64.deb` in its folder. For the AppImage, run `chmod +x PDF.Studio_*.AppImage` once.

Not sure which Mac you have? Look at **Apple menu → About This Mac**.

[![Install directly using the terminal](https://img.shields.io/badge/Install%20directly%20using%20the%20terminal-171933?style=for-the-badge)](docs/INSTALL.md)

<details>
<summary><b>Update or uninstall</b></summary>

<br>

**Update:** PDF Studio tells you when a new version is out. To look yourself, use **?** → **Check for updates**.

**Uninstall:** your PDFs are never touched.

| System | How |
|---|---|
| Windows | **?** → **Preferences** → **Uninstall…**, or Windows **Settings → Apps** |
| Mac | Move **PDF Studio** from Applications to the Trash |
| Ubuntu | `sudo apt remove pdf-studio` |
| AppImage | Delete the file |

</details>

## First steps

1. **Open a PDF.** Drop it onto the window, or click **Open PDF**.
2. **Change it.** Use **Edit** to mark it up, or **Organize pages** to rearrange it.
3. **Export it.** Press Ctrl + S (⌘ S on a Mac). Until then your changes are kept in the app, even if it crashes.

Converting Word, PowerPoint or Excel uses the free LibreOffice: the full Mac installation includes it, elsewhere click **Get LibreOffice** under **Convert** once. The **[User manual](docs/USER_MANUAL.md)** explains every tool and shortcut.

<details>
<summary><b>Screenshots</b></summary>

<br>

| Start screen | Dark mode |
|---|---|
| <img src="docs/screenshots/home.webp" alt="Start screen with buttons to open, create and convert"> | <img src="docs/screenshots/viewer-dark.webp" alt="Reading a PDF in dark mode"> |
| **Convert** | **Organize pages** |
| <img src="docs/screenshots/convert.webp" alt="Convert screen with every conversion"> | <img src="docs/screenshots/organize.webp" alt="Organizing the pages of a PDF"> |

</details>

## Privacy

No account and no uploads: your files never leave your computer. PDF Studio goes online only to check for updates, which you can turn off, and to download LibreOffice or a font when you ask. More in [SECURITY.md](SECURITY.md).

## Credits and license

Made by [Selina Akter Mim](https://github.com/Mimmmooo) and [Hasibur Rahman Ayon](https://github.com/hasiiib). For a suggestion or a problem, write to [hasiibur.rahmaan@gmail.com](mailto:hasiibur.rahmaan@gmail.com). If you like PDF Studio, a star helps other people find it.

Free and open source under the [MIT License](LICENSE), built on [other open-source projects](THIRD_PARTY_NOTICES.md) such as LibreOffice, pdf.js and pdf-lib. The built-in dictionary comes from Open English WordNet and Wiktionary, under [CC BY-SA 4.0](THIRD_PARTY_NOTICES.md#dictionary).
