# Security and privacy

## Reporting a problem

Please report security problems privately, not in a public issue: open the repository's
**Security** tab and choose **Report a vulnerability**. Include the steps to reproduce and the
version of PDF Studio. You will get an answer as soon as possible.

## What PDF Studio does with your files

- Everything runs on your computer: there is no telemetry, no analytics and no cloud
  conversion. The content security policy only allows the app's own files and its connection to
  the desktop shell.
- The app goes online for three things only: looking for updates on this project's GitHub releases
  (and downloading one if you want it), downloading LibreOffice from The Document Foundation
  when you choose to install it, and downloading a font from Google Fonts when you click **Add**
  next to its name. It sends nothing about you or your files (the server sees your IP address, as
  with any download, and Google the name of the font). Turn the update check off under **?** → **Check for updates** → **Off**.
- Updates are signed. The app checks the signature and the version it was made for after the
  download and again before installing, and refuses anything that does not match.
- LibreOffice downloads are compared with a SHA-256 that is part of the app, and refused if they
  do not match.
- The Mac installer gives the app to the system account, so deleting or replacing it needs an
  administrator's password. The app itself runs as you, without special rights; it asks macOS for
  your password only to install an update, once to remove the separate uninstaller of versions
  up to 0.12, and once if you allow it to change its icon after updating from a version before
  0.14. Administrators can add an icon file to the app, but not change or remove its contents.
- The Windows installer works for your user only and needs no administrator. On Ubuntu the `.deb`
  belongs to the system, which asks for your password to install an update.
- The app's own links open a fixed list of addresses (this project, its authors, their other
  projects and their e-mail). A link in a PDF opens only when you click it, and only if it is a
  web page (`http`, `https`) or an e-mail address; never a file or another app.
- The list of recent files (names and folders), and the page you left each PDF at, are kept on
  your computer only. You can clear them
  or turn this off in Preferences.
- So that a crash loses nothing, a PDF you change is kept with its edit history in the app's own
  data on your computer: the pages, your changes, and the file's name and folder. It is not
  encrypted. The history of exported PDFs is deleted after 30 days, when you clear it in
  Preferences, or when you close the PDF if **Remember recent files** is off. Changes you have not
  exported stay until you export or delete them. Deleting the app on a Mac leaves this data in
  `~/Library/WebKit/com.pdfstudio.desktop`.
- Files are only read when you open them and only written where you choose to export.
  Exporting writes a temporary file first and then replaces the target, so a crash cannot leave a
  half-written PDF.
- The app log (macOS: `~/Library/Logs/com.pdfstudio.desktop/pdf-studio.log`) records errors and
  save steps, including file names and folders. It stays on your computer.
- **Edit existing text covers, it does not erase.** Replaced text is hidden under a box but is
  still inside the PDF. Do not use it to remove private information.

## Rules for this repository

- Never commit secrets: API keys, tokens, passwords, signing certificates, the update signing key or `.env` files.
  `.gitignore` blocks the common ones; GitHub secret scanning and push protection should stay on.
- Test files and screenshots must use made-up content, never real documents or personal data.
- Use your GitHub `noreply` address for commits (GitHub → Settings → Emails → **Keep my email
  addresses private** and **Block command line pushes that expose my email**).
- Third-party dependencies must use a permissive licence and be listed in
  [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

