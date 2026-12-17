#!/usr/bin/env bash
# Download LibreOffice and unpack it into a folder that the app bundles as a resource.
#
#   scripts/fetch-libreoffice.sh <platform> <destination>
#
# platform:    linux-x86_64 | windows-x86_64 | macos-aarch64 | macos-x86_64
# destination: usually src-tauri/libreoffice (see src-tauri/tauri.libreoffice.conf.json)
#
# The result matches what src-tauri/src/office.rs looks for:
#   Linux    <destination>/program/soffice
#   Windows  <destination>/program/soffice.exe
#   macOS    <destination>/LibreOffice.app/Contents/MacOS/soffice
#
# The version is the one in src-tauri/converter.json, which the app also uses when the converter
# is added later. LIBREOFFICE_VERSION picks another one.
# LIBREOFFICE_CACHE keeps downloads between runs (default: ~/.cache/pdf-studio-libreoffice).
set -euo pipefail

platform="${1:?platform}"
destination="${2:?destination}"
base="https://download.documentfoundation.org/libreoffice/stable"
pinned="$(dirname "$0")/../src-tauri/converter.json"
cache="${LIBREOFFICE_CACHE:-$HOME/.cache/pdf-studio-libreoffice}"

pin() { node -p "const c = JSON.parse(require('fs').readFileSync(process.argv[1])); $1" "$pinned"; }
version="${LIBREOFFICE_VERSION:-$(pin c.version)}"

case "$platform" in
  linux-x86_64) file="LibreOffice_${version}_Linux_x86-64_deb.tar.gz"; folder="deb/x86_64" ;;
  windows-x86_64) file="LibreOffice_${version}_Win_x86-64.msi"; folder="win/x86_64" ;;
  macos-aarch64) file="LibreOffice_${version}_MacOS_aarch64.dmg"; folder="mac/aarch64" ;;
  macos-x86_64) file="LibreOffice_${version}_MacOS_x86-64.dmg"; folder="mac/x86_64" ;;
  *) echo "Unknown platform: $platform" >&2; exit 2 ;;
esac
url="$base/$version/$folder/$file"

mkdir -p "$cache"
archive="$cache/$file"
if [[ ! -s "$archive" ]]; then
  echo "Downloading LibreOffice $version: $url"
  if ! curl -fL --retry 3 --retry-delay 5 -o "$archive.part" "$url"; then
    # Older versions move to the archive, where they carry the full build number.
    build="$(pin c.build)"
    [[ "$version" == "$(pin c.version)" ]] || exit 1
    url="https://downloadarchive.documentfoundation.org/libreoffice/old/$build/$folder/${file/$version/$build}"
    echo "Trying the archive: $url"
    curl -fL --retry 3 --retry-delay 5 -o "$archive.part" "$url"
  fi
  mv "$archive.part" "$archive"
fi

# Refuse a download that does not match: Mac packages have their SHA-256 in converter.json, the
# others are compared with the one the download server publishes.
expected=""
if [[ "$version" == "$(pin c.version)" ]]; then
  expected="$(pin "c.downloads['$platform']?.sha256 ?? ''")"
fi
if [[ -z "$expected" ]]; then
  expected="$(curl -fsSL --retry 3 "$url.sha256" 2>/dev/null | grep -oE '[0-9a-f]{64}' | head -n 1 || true)"
fi
if [[ -n "$expected" ]]; then
  if command -v sha256sum >/dev/null; then
    actual="$(sha256sum "$archive" | cut -d ' ' -f 1)"
  else
    actual="$(shasum -a 256 "$archive" | cut -d ' ' -f 1)"
  fi
  if [[ "$actual" != "$expected" ]]; then
    echo "Checksum mismatch for $file (expected $expected, got $actual)" >&2
    rm -f "$archive"
    exit 1
  fi
  echo "Checksum OK"
else
  echo "::warning::No published SHA-256 found for $file; continuing without a checksum check."
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
rm -rf "$destination"
mkdir -p "$destination"

case "$platform" in
  linux-x86_64)
    tar -xzf "$archive" -C "$work"
    mkdir -p "$work/root"
    for package in "$work"/*/DEBS/*.deb; do
      dpkg-deb -x "$package" "$work/root"
    done
    source_dir="$(find "$work/root/opt" -maxdepth 1 -type d -name 'libreoffice*' | head -n 1)"
    cp -a "$source_dir/." "$destination/"
    soffice="$destination/program/soffice"
    ;;
  windows-x86_64)
    # An administrative install unpacks the MSI without installing anything.
    msiexec //a "$(cygpath -w "$archive")" //qn TARGETDIR="$(cygpath -w "$work/msi")"
    found="$(find "$work/msi" -type f -iname soffice.exe -path '*program*' | head -n 1)"
    cp -a "$(dirname "$(dirname "$found")")/." "$destination/"
    soffice="$destination/program/soffice.exe"
    ;;
  macos-*)
    hdiutil attach -nobrowse -readonly -noautoopen -mountpoint "$work/mount" "$archive" >/dev/null
    ditto "$work/mount/LibreOffice.app" "$destination/LibreOffice.app"
    hdiutil detach "$work/mount" -force >/dev/null || true
    soffice="$destination/LibreOffice.app/Contents/MacOS/soffice"
    ;;
esac

# Converting files needs neither offline help nor spelling dictionaries, document templates,
# clip art or the user-interface translations, so they are left out to keep installers small.
# (The macOS app is left whole so its signature stays valid.)
rm -rf "$destination/help"
if [[ "$platform" != macos-* ]]; then
  rm -rf "$destination/share/extensions" "$destination/share/gallery" \
    "$destination/share/template" "$destination/share/wizards"
  if [[ -d "$destination/program/resource" ]]; then
    find "$destination/program/resource" -mindepth 1 -maxdepth 1 -type d \
      ! -name 'en-US' ! -name 'en-GB' ! -name 'common' -exec rm -rf {} +
  fi
fi

if [[ ! -f "$soffice" ]]; then
  echo "LibreOffice was unpacked, but $soffice is missing." >&2
  exit 1
fi
echo "$version" > "$destination/PDF-STUDIO-LIBREOFFICE-VERSION"
echo "LibreOffice $version is ready in $destination ($(du -sh "$destination" | cut -f 1))"
