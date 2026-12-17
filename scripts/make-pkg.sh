#!/usr/bin/env bash
# Make the Mac installer (.pkg) from a built app and LibreOffice.
#
#   scripts/make-pkg.sh "<path to PDF Studio.app>" <LibreOffice folder> <aarch64|x64> <output .pkg>
#
# The LibreOffice folder is the one scripts/fetch-libreoffice.sh fills. The installer has two
# options: the app (always installed, with its uninstaller) and the document converter.
set -euo pipefail

app="${1:?app}"
office="${2:?LibreOffice folder}"
arch="${3:?architecture}"
output="${4:?output pkg}"
cd "$(dirname "$0")/.."
files="packaging/macos"

case "$arch" in
  # Without "arm64" here macOS would ask for Rosetta to run the installer.
  aarch64) host="arm64" ;;
  x64) host="x86_64,arm64" ;;
  *) echo "Unknown architecture: $arch" >&2; exit 2 ;;
esac
version="$(node -p "require('./package.json').version")"
converter_version="$(cat "$office/PDF-STUDIO-LIBREOFFICE-VERSION")"
plist() { /usr/libexec/PlistBuddy -c "$2" "$1"; }
min_os="$(plist "$app/Contents/Info.plist" 'Print :LSMinimumSystemVersion')"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/app/Applications" "$work/parts" "$work/resources" \
  "$work/converter/Library/Application Support/PDF Studio/converter"

# The app and its uninstaller.
ditto "$app" "$work/app/Applications/PDF Studio.app"
uninstaller="$work/app/Applications/Uninstall PDF Studio.app"
osacompile -o "$uninstaller" "$files/uninstall.applescript"
cp src-tauri/icons/icon.icns "$uninstaller/Contents/Resources/applet.icns"
rm -f "$uninstaller/Contents/Resources/Assets.car"
info="$uninstaller/Contents/Info.plist"
plist "$info" 'Delete :CFBundleIconName' 2>/dev/null || true
plist "$info" 'Add :CFBundleIdentifier string com.pdfstudio.uninstaller' 2>/dev/null ||
  plist "$info" 'Set :CFBundleIdentifier com.pdfstudio.uninstaller'
plist "$info" 'Set :CFBundleName Uninstall PDF Studio'
# The script only shows dialogs; it needs none of the permissions osacompile asks for.
for key in HomeKit AppleMusic Calendars Siri Camera Microphone Reminders Contacts PhotoLibrary; do
  plist "$info" "Delete :NS${key}UsageDescription" 2>/dev/null || true
done
codesign --force --sign - "$uninstaller"

ditto "$office/LibreOffice.app" \
  "$work/converter/Library/Application Support/PDF Studio/converter/LibreOffice.app"

# component <name> <identifier> <version> [pkgbuild options…]
component() {
  local name="$1" id="$2" number="$3" index=0
  shift 3
  pkgbuild --analyze --root "$work/$name" "$work/$name.plist" >/dev/null
  # Always install to these exact places (macOS would otherwise follow a copy that was moved),
  # and let people go back to an older version.
  while plist "$work/$name.plist" "Print :$index" >/dev/null 2>&1; do
    for key in BundleIsRelocatable BundleIsVersionChecked; do
      plist "$work/$name.plist" "Delete :$index:$key" 2>/dev/null || true
      plist "$work/$name.plist" "Add :$index:$key bool false"
    done
    index=$((index + 1))
  done
  # "recommended" makes root the owner, so the app is not deleted by accident.
  pkgbuild --root "$work/$name" --component-plist "$work/$name.plist" --identifier "$id" \
    --version "$number" --install-location / --ownership recommended "$@" "$work/parts/$name.pkg"
}
component app com.pdfstudio.desktop.app "$version" --scripts "$files/scripts"
component converter com.pdfstudio.desktop.converter "$converter_version"

cp "$files"/resources/*.html "$work/resources/"
cp LICENSE "$work/resources/license.txt"
sed -e "s/@VERSION@/$version/g" -e "s/@CONVERTER_VERSION@/$converter_version/g" \
  -e "s/@HOST@/$host/g" -e "s/@MIN_OS@/$min_os/g" "$files/distribution.xml" > "$work/distribution.xml"
mkdir -p "$(dirname "$output")"
rm -f "$output"
productbuild --distribution "$work/distribution.xml" --resources "$work/resources" \
  --package-path "$work/parts" "$output"
echo "Created $output ($(du -h "$output" | cut -f 1))"
