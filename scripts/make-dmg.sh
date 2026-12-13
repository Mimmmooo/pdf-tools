#!/usr/bin/env bash
# Make a compressed .dmg from a built .app (with a shortcut to Applications).
#
#   scripts/make-dmg.sh "<path to PDF Studio.app>" <output .dmg>
#
# Tauri's own dmg step mounts a writable image to arrange the window, and with LibreOffice
# inside (about 1 GB) macOS often keeps that image busy so it cannot be ejected. Creating the
# image straight from a folder never mounts anything.
set -euo pipefail

app="${1:?app}"
output="${2:?output dmg}"
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT

ditto "$app" "$staging/$(basename "$app")"
ln -s /Applications "$staging/Applications"
rm -f "$output"
for attempt in 1 2 3; do
  if hdiutil create -volname "PDF Studio" -srcfolder "$staging" -fs HFS+ \
    -format UDZO -imagekey zlib-level=9 -ov "$output"; then
    echo "Created $output ($(du -h "$output" | cut -f 1))"
    exit 0
  fi
  echo "hdiutil failed (attempt $attempt); retrying in 10 seconds…"
  sleep 10
done
exit 1
