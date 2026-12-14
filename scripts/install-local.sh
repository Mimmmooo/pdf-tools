#!/usr/bin/env bash
# Build PDF Studio from this folder and install it over the copy in /Applications (macOS).
#
#   scripts/install-local.sh
#
# Uses the Mac's own architecture, bundles LibreOffice (downloaded once into
# src-tauri/libreoffice), replaces /Applications/PDF Studio.app and opens it.
set -euo pipefail

cd "$(dirname "$0")/.."

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "This script is for macOS." >&2
  exit 1
fi

case "$(uname -m)" in
  arm64) target="aarch64-apple-darwin" office="macos-aarch64" ;;
  x86_64) target="x86_64-apple-darwin" office="macos-x86_64" ;;
  *) echo "Unknown Mac architecture: $(uname -m)" >&2; exit 1 ;;
esac

version="$(node -p "require('./package.json').version")"
echo "==> Building PDF Studio $version for $target"

echo "==> Installing dependencies"
npm install

rustup target add "$target" >/dev/null 2>&1 || true

if [[ ! -x "src-tauri/libreoffice/LibreOffice.app/Contents/MacOS/soffice" ]]; then
  echo "==> Downloading LibreOffice (first time only)"
  scripts/fetch-libreoffice.sh "$office" src-tauri/libreoffice
fi

echo "==> Building the app (this takes a while)"
npm run tauri -- build --target "$target" --bundles app \
  --config src-tauri/tauri.libreoffice.conf.json

built="src-tauri/target/$target/release/bundle/macos/PDF Studio.app"
installed="/Applications/PDF Studio.app"
if [[ ! -d "$built" ]]; then
  echo "Build finished but $built was not found." >&2
  exit 1
fi

echo "==> Installing into /Applications"
osascript -e 'quit app "PDF Studio"' >/dev/null 2>&1 || true
sleep 1
rm -rf "$installed"
ditto "$built" "$installed"
xattr -dr com.apple.quarantine "$installed" 2>/dev/null || true

echo "==> PDF Studio $version installed. Opening it."
open "$installed"
