#!/usr/bin/env bash
# Build PDF Studio from this folder and install it on this Mac, replacing an older copy.
#
#   scripts/install-local.sh              full installation
#   scripts/install-local.sh --choose     open the installer, to choose what to install
#
# Uses the Mac's own architecture and the same installer as a release. LibreOffice is
# downloaded once into src-tauri/libreoffice. macOS asks for your password.
set -euo pipefail

cd "$(dirname "$0")/.."
choose="${1:-}"
if [[ -n "$choose" && "$choose" != "--choose" ]]; then
  echo "Usage: scripts/install-local.sh [--choose]" >&2
  exit 2
fi

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "This script is for macOS." >&2
  exit 1
fi

case "$(uname -m)" in
  arm64) target="aarch64-apple-darwin" office="macos-aarch64" arch="aarch64" ;;
  x86_64) target="x86_64-apple-darwin" office="macos-x86_64" arch="x64" ;;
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
npm run tauri -- build --target "$target" --bundles app

built="src-tauri/target/$target/release/bundle/macos/PDF Studio.app"
installed="/Applications/PDF Studio.app"
if [[ ! -d "$built" ]]; then
  echo "Build finished but $built was not found." >&2
  exit 1
fi

echo "==> Making the installer"
package="src-tauri/target/$target/release/bundle/pkg/PDF.Studio_${version}_$arch.pkg"
scripts/make-pkg.sh "$built" src-tauri/libreoffice "$arch" "$package"

if [[ "$choose" == "--choose" ]]; then
  echo "==> Opening the installer. Follow its steps."
  open "$package"
  exit 0
fi

echo "==> Quitting PDF Studio (save your work if it asks)"
osascript -e 'quit app "PDF Studio"' >/dev/null 2>&1 || true
for _ in $(seq 60); do
  pgrep -x pdf-studio >/dev/null || break
  sleep 1
done
if pgrep -x pdf-studio >/dev/null; then
  echo "PDF Studio is still open. Quit it and run this again." >&2
  exit 1
fi

echo "==> Installing (macOS asks for your password)"
sudo installer -pkg "$package" -target /

echo "==> PDF Studio $version installed. Opening it."
open "$installed"
