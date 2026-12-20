<div align="center">

<img src="docs/logo.png" width="96" alt="PDF Studio logo">

# PDF Studio

**Read, edit, organize, create and convert PDFs. Free, offline, on your own computer.**

[![Latest release](https://img.shields.io/github/v/release/Mimmmooo/pdf-tools?label=download&color=5b5bf0)](https://github.com/Mimmmooo/pdf-tools/releases/latest)
![Windows 10 and 11](https://img.shields.io/badge/Windows-10%20%7C%2011-171933)
![macOS](https://img.shields.io/badge/macOS-Apple%20Silicon%20%7C%20Intel-171933)
![Ubuntu 24.04 or newer](https://img.shields.io/badge/Ubuntu-24.04%2B-171933)
[![License: MIT](https://img.shields.io/badge/license-MIT-8b5cf6)](LICENSE)

[Download](#download) · [Install](#install) · [First steps](#first-steps) · [User manual](docs/USER_MANUAL.md) · [Report a problem](https://github.com/Mimmmooo/pdf-tools/issues)

<img src="docs/screenshots/edit.webp" alt="PDF Studio editing a report: a highlighted sentence, an underline, a circled number and an equation" width="860">

</div>

## What you can do

| | |
|---|---|
| **Read** | Tabs, contents list, links, search, thumbnails, book view, full screen, printing and dark mode |
| **Look up** | Select a word or phrase to see its meaning in Bangla or English, offline |
| **Edit** | Move or remove any text, picture or drawing on the page, highlight, draw, insert pictures, equations, shapes, text and notes, or replace existing text, in English, Bangla and more |
| **Fonts** | 135 built-in families, with matches for the Word fonts and Bangla fonts, and all 2,000 Google Docs fonts to add |
| **Organize** | Reorder, rotate, delete, extract and split pages, or add pages from other PDFs |
| **Create** | Blank PDFs, written documents, combined files, page numbers and watermarks |
| **Convert** | Word, PowerPoint, Excel and pictures to PDF, and PDFs back to Word, PowerPoint, images or text |
| **Text in pictures** | Select, copy, search, edit or convert the text of scans, photos and screenshots, in Bangla and English, on your computer |

Your files never leave your computer: no account, no uploads. There are 11 themes, and you can make your own.

## Download

Open the **[latest release](https://github.com/Mimmmooo/pdf-tools/releases/latest)** and pick your file under **Assets**:

| Your computer | File ending in |
|---|---|
| **Windows** 10 or 11 (64-bit) | `x64-setup.exe` |
| **Mac** with Apple Silicon (M1 or newer) | `aarch64.pkg` |
| **Mac** with an Intel processor | `x64.pkg` |
| **Ubuntu** 24.04 or newer, Debian 13 | `amd64.deb` |
| **Other Linux**, or no installation | `amd64.AppImage` |

Not sure which Mac you have? Look at **Apple menu → About This Mac**.

## Install

### With one command

Open a terminal, paste the command for your computer and press Enter. It downloads the newest version and installs it; there is nothing else to download.

**Windows** 10 or 11: open **PowerShell** from the Start menu.

```powershell
$ProgressPreference = 'SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol = 'Tls12'
$list = "$env:TEMP\pdf-studio.json"; $setup = "$env:TEMP\pdf-studio-setup.exe"
Invoke-WebRequest https://github.com/Mimmmooo/pdf-tools/releases/latest/download/latest-windows.json -OutFile $list -UseBasicParsing
$url = (Select-String -Path $list -Pattern 'https://[^"]*_x64-setup\.exe').Matches[0].Value
Invoke-WebRequest $url -OutFile $setup -UseBasicParsing
Start-Process $setup -ArgumentList '/S' -Wait; Remove-Item $list, $setup
```

**Mac**, Apple Silicon or Intel: open **Terminal** from Applications → Utilities. It asks for your Mac password, and installs the document converter (LibreOffice) too.

```bash
a=$([ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ] && echo aarch64 || echo x64)
url=$(curl -fsSL https://github.com/Mimmmooo/pdf-tools/releases/latest/download/latest-darwin.json | grep -o "https://[^\"]*_${a}\.app\.tar\.gz" | head -n 1)
curl -fL "${url%.app.tar.gz}.pkg" -o /tmp/PDF-Studio.pkg && sudo installer -pkg /tmp/PDF-Studio.pkg -target /
rm -f /tmp/PDF-Studio.pkg
```

**Ubuntu** 24.04 or newer, or Debian 13: open **Terminal**. It asks for your password.

```bash
url=$(curl -fsSL https://github.com/Mimmmooo/pdf-tools/releases/latest/download/latest-linux.json | grep -o 'https://[^"]*_amd64\.deb' | head -n 1)
curl -fL "$url" -o /tmp/pdf-studio.deb && sudo apt install -y /tmp/pdf-studio.deb
rm -f /tmp/pdf-studio.deb
```

Then open **PDF Studio** from the Start menu, Applications or your apps. Run the same command again to update, after closing PDF Studio.

### From a download

The installers are not signed with a paid certificate yet, so Windows and macOS show a warning the first time you open a downloaded one.

#### Windows

1. Open the `.exe` file. If Windows shows a warning, choose **More info → Run anyway**.
2. Follow the steps. You don't need to be an administrator.
3. Open **PDF Studio** from the Start menu.

#### Mac

1. Open the `.pkg` file. When macOS blocks it, go to **System Settings → Privacy & Security**, scroll down and choose **Open Anyway**.
2. Choose what to install. Untick **Document converter (LibreOffice)** to save about 800 MB.
3. Enter your Mac password, then open **PDF Studio** from Applications.

#### Ubuntu

1. Open a terminal in the folder with the download.
2. Run `sudo apt install ./PDF.Studio_*_amd64.deb`
3. Open **PDF Studio** from your apps.

For the AppImage, run `chmod +x PDF.Studio_*.AppImage` once, then open the file.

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
3. **Export it.** Press Ctrl + S (⌘ S on a Mac) and choose where. Until then your changes are kept in the app, even if it crashes. Your original stays as it is unless you replace it.

**Converting Word, PowerPoint or Excel?** This uses LibreOffice, which is free. The full Mac installation includes it. Otherwise, open **Convert**, choose the conversion, then click **Get LibreOffice**. You only do this once.

The **[User manual](docs/USER_MANUAL.md)** explains every tool and shortcut, and helps when something goes wrong.

## Screenshots

| Start screen | Dark mode |
|---|---|
| <img src="docs/screenshots/home.webp" alt="Start screen with buttons to open, create and convert"> | <img src="docs/screenshots/viewer-dark.webp" alt="Reading a PDF in dark mode"> |
| **Convert** | **Organize pages** |
| <img src="docs/screenshots/convert.webp" alt="Convert screen with every conversion"> | <img src="docs/screenshots/organize.webp" alt="Organizing the pages of a PDF"> |

## Privacy

PDF Studio goes online only to check GitHub for updates, which you can turn off, and to download LibreOffice or a font when you ask for it. Nothing about you or your files is sent. More in [SECURITY.md](SECURITY.md).

## Credits and license

Made by [Selina Akter Mim](https://github.com/Mimmmooo) and [Hasibur Rahman Ayon](https://github.com/hasiiib). Send suggestions to [hasiibur.rahmaan@gmail.com](mailto:hasiibur.rahmaan@gmail.com). If you like PDF Studio, a star helps other people find it.

Free and open source under the [MIT License](LICENSE). It builds on [other open-source projects](THIRD_PARTY_NOTICES.md), including LibreOffice, pdf.js and pdf-lib. The built-in dictionary comes from Open English WordNet and Wiktionary and is under [CC BY-SA 4.0](THIRD_PARTY_NOTICES.md#dictionary).
