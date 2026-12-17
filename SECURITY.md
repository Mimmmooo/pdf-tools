# Security and privacy

## Reporting a problem

Please report security problems privately, not in a public issue: open the repository's
**Security** tab and choose **Report a vulnerability**. Include the steps to reproduce and the
version of PDF Studio. You will get an answer as soon as possible.

## What PDF Studio does with your files

- Everything runs on your computer: there is no telemetry, no analytics and no cloud
  conversion. The content security policy only allows the app's own files and its connection to
  the desktop shell.
- The app goes online for two things only: looking for updates on this project's GitHub releases
  (and downloading one if you want it), and downloading LibreOffice from The Document Foundation
  when you choose to install it. It sends nothing about you or your files (the server sees your
  IP address, as with any download). Turn it off under **?** → **Check for updates** → **Off**.
- Updates are signed. The app checks the signature and the version it was made for after the
  download and again before installing, and refuses anything that does not match.
- LibreOffice downloads are compared with a SHA-256 that is part of the app, and refused if they
  do not match.
- The Mac installer gives the app to the system account, so deleting or replacing it needs an
  administrator's password. The app itself runs as you, without special rights; it asks macOS for
  your password only to install an update or to uninstall.
- The Windows installer works for your user only and needs no administrator. On Ubuntu the `.deb`
  belongs to the system, which asks for your password to install an update.
- Links in the app open a fixed list of addresses (this project, its authors, their e-mail).
- The list of recent files (names and folders) is kept on your computer only. You can clear it
  or turn it off in Preferences.
- Files are only read when you open them and only written where you choose to save.
  Saving writes a temporary file first and then replaces the target, so a crash cannot leave a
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

## The self-hosted Mac runner

macOS CI and release jobs run on the owner's Mac. Because this repository is public, anyone can
open a pull request, and a pull request can change the workflow files it runs. To keep other
people's code off that Mac:

1. **Settings → Actions → General → "Approval for running fork pull request workflows from
   contributors"**: choose **Require approval for all external contributors**. Before
   approving, check that the pull request does not change anything under `.github/`.
2. Only approve workflow runs from people you trust.
3. Keep the runner as a normal user account (not an administrator) and stop it when it is not
   needed.

Workflows give their token read-only access except where a job must publish a release.
