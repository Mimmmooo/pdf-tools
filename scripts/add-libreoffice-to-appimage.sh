#!/usr/bin/env bash
# Put the bundled LibreOffice into an AppImage that Tauri built without it.
#
#   scripts/add-libreoffice-to-appimage.sh <AppImage> <LibreOffice folder>
#
# Tauri's AppImage step runs linuxdeploy, which tries to rewrite every library it finds and
# fails on LibreOffice. So the AppImage is built without LibreOffice, unpacked, given the
# LibreOffice folder where the app looks for its resources, and packed again with appimagetool.
set -euo pipefail

appimage="$(cd "$(dirname "${1:?AppImage}")" && pwd)/$(basename "$1")"
libreoffice="$(cd "${2:?LibreOffice folder}" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

tool="${APPIMAGETOOL:-$HOME/.cache/pdf-studio-libreoffice/appimagetool-x86_64.AppImage}"
if [[ ! -x "$tool" ]]; then
  mkdir -p "$(dirname "$tool")"
  curl -fL --retry 3 -o "$tool" \
    https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-x86_64.AppImage
  chmod +x "$tool"
fi

chmod +x "$appimage"
(cd "$work" && "$appimage" --appimage-extract >/dev/null)
root="$work/squashfs-root"

# Tauri resolves resources to <AppDir>/usr/lib/<product name>/ on Linux.
resources="$(find "$root/usr/lib" -mindepth 1 -maxdepth 1 -type d -name 'PDF Studio' | head -n 1)"
if [[ -z "$resources" ]]; then
  resources="$root/usr/lib/PDF Studio"
  mkdir -p "$resources"
fi
rm -rf "$resources/libreoffice"
cp -a "$libreoffice" "$resources/libreoffice"

# Unpacking leaves folders readable only by the current user; every user must be able to run it.
chmod -R a+rX "$root"
chmod 755 "$root"

# appimagetool is itself an AppImage; extract-and-run avoids needing FUSE on build machines.
ARCH=x86_64 APPIMAGE_EXTRACT_AND_RUN=1 "$tool" --no-appstream "$root" "$work/out.AppImage" >/dev/null
mv "$work/out.AppImage" "$appimage"
chmod +x "$appimage"
echo "Added LibreOffice to $(basename "$appimage") ($(du -h "$appimage" | cut -f 1))"
