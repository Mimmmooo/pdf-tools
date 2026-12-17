#!/usr/bin/env bash
# Check that a built installer contains a working LibreOffice: unpack the installer, find the
# bundled soffice, and convert a small text file to PDF with it.
#
#   scripts/smoke-test-office.sh <platform> <bundle folder>
#
# platform: linux-x86_64 (.deb) | linux-appimage | windows-x86_64 | macos-aarch64 | macos-x86_64
set -euo pipefail

platform="${1:?platform}"
bundle="${2:?bundle folder}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

case "$platform" in
  linux-x86_64)
    package="$(find "$bundle" -name '*.deb' | head -n 1)"
    dpkg-deb -x "$package" "$work/root"
    soffice="$(find "$work/root" -path '*libreoffice/program/soffice' -type f | head -n 1)"
    ;;
  linux-appimage)
    package="$(find "$bundle" -name '*.AppImage' | head -n 1)"
    package="$(cd "$(dirname "$package")" && pwd)/$(basename "$package")"
    chmod +x "$package"
    (cd "$work" && "$package" --appimage-extract >/dev/null)
    soffice="$(find "$work/squashfs-root" -path '*libreoffice/program/soffice' -type f | head -n 1)"
    ;;
  windows-x86_64)
    package="$(find "$bundle" -name '*.msi' | head -n 1)"
    msiexec //a "$(cygpath -w "$package")" //qn TARGETDIR="$(cygpath -w "$work/root")"
    soffice="$(find "$work/root" -ipath '*libreoffice/program/soffice.exe' -type f | head -n 1)"
    ;;
  macos-*)
    package="$(find "$bundle" -name '*.pkg' | head -n 1)"
    pkgutil --expand-full "$package" "$work/pkg"
    for part in "app.pkg/Payload/Applications/PDF Studio.app/Contents/MacOS/pdf-studio" \
      "app.pkg/Payload/Applications/Uninstall PDF Studio.app/Contents/MacOS/applet"; do
      if [[ ! -x "$work/pkg/$part" ]]; then echo "The installer does not contain $part." >&2; exit 1; fi
    done
    # The same place as office.rs looks in (SHARED_CONVERTER).
    soffice="$work/pkg/converter.pkg/Payload/Library/Application Support/PDF Studio/converter/LibreOffice.app/Contents/MacOS/soffice"
    if [[ ! -x "$soffice" ]]; then soffice=""; fi
    if [[ "$platform" == "macos-x86_64" && "$(uname -m)" == "arm64" ]] &&
      ! arch -x86_64 /usr/bin/true 2>/dev/null; then
      echo "Found $soffice; Rosetta is not installed here, so the Intel build is not run."
      exit 0
    fi
    ;;
  *) echo "Unknown platform: $platform" >&2; exit 2 ;;
esac

if [[ -z "${soffice:-}" ]]; then
  echo "The installer ($package) does not contain LibreOffice." >&2
  exit 1
fi
echo "Bundled LibreOffice: $soffice"
echo "Installer size: $(du -h "$package" | cut -f 1)"

profile="$work/profile"
if [[ "$platform" == windows-* ]]; then
  profile_url="file:///$(cygpath -m "$profile")"
  native() { cygpath -w "$1"; }
else
  profile_url="file://$profile"
  native() { printf '%s' "$1"; }
fi

# convert <input> <export filter> [import filter]: runs the bundled LibreOffice like the app does.
convert() {
  local input="$1" export_filter="$2" import_filter="${3:-}"
  local args=("-env:UserInstallation=$profile_url" --headless --norestore --nolockcheck)
  if [[ -n "$import_filter" ]]; then args+=("--infilter=$import_filter"); fi
  "$soffice" "${args[@]}" --convert-to "$export_filter" --outdir "$(native "$work/out")" \
    "$(native "$input")"
}

expect_file() {
  if [[ ! -s "$work/out/$1" ]]; then
    echo "The bundled LibreOffice did not produce $1." >&2
    exit 1
  fi
}

mkdir -p "$work/out"
printf 'PDF Studio smoke test\n' > "$work/check.txt"
printf 'Item,Qty\nPen,3\n' > "$work/table.csv"

# Text to Word, Word to PDF (Writer).
convert "$work/check.txt" "docx:MS Word 2007 XML"
expect_file check.docx
mv "$work/out/check.docx" "$work/letter.docx"
convert "$work/letter.docx" pdf
expect_file letter.pdf
head -c 5 "$work/out/letter.pdf" | grep -q '%PDF-'

# CSV to Excel, Excel to PDF (Calc).
convert "$work/table.csv" "xlsx:Calc Office Open XML" "CSV:44,34,76,1"
expect_file table.xlsx
mv "$work/out/table.xlsx" "$work/sheet.xlsx"
convert "$work/sheet.xlsx" pdf
expect_file sheet.pdf

# PDF to Word and PowerPoint (PDF import into Writer and Impress).
cp "$work/out/letter.pdf" "$work/source.pdf"
convert "$work/source.pdf" "docx:MS Word 2007 XML" writer_pdf_import
expect_file source.docx
convert "$work/source.pdf" "pptx:Impress Office Open XML" impress_pdf_import
expect_file source.pptx

echo "The bundled LibreOffice converted Word, Excel and PDF files."
