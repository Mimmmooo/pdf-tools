#!/usr/bin/env bash
# Check that a built installer contains a working LibreOffice: unpack the installer, find the
# bundled soffice, and convert a small text file to PDF with it.
#
#   scripts/smoke-test-office.sh <platform> <bundle folder>
#
# platform: linux-x86_64 | windows-x86_64 | macos-aarch64 | macos-x86_64
set -euo pipefail

platform="${1:?platform}"
bundle="${2:?bundle folder}"
work="$(mktemp -d)"
cleanup() {
  if [[ -d "$work/mount" ]]; then hdiutil detach "$work/mount" -force >/dev/null 2>&1 || true; fi
  rm -rf "$work"
}
trap cleanup EXIT

case "$platform" in
  linux-x86_64)
    package="$(find "$bundle" -name '*.deb' | head -n 1)"
    dpkg-deb -x "$package" "$work/root"
    soffice="$(find "$work/root" -path '*libreoffice/program/soffice' -type f | head -n 1)"
    ;;
  windows-x86_64)
    package="$(find "$bundle" -name '*.msi' | head -n 1)"
    msiexec //a "$(cygpath -w "$package")" //qn TARGETDIR="$(cygpath -w "$work/root")"
    soffice="$(find "$work/root" -ipath '*libreoffice/program/soffice.exe' -type f | head -n 1)"
    ;;
  macos-*)
    package="$(find "$bundle" -name '*.dmg' | head -n 1)"
    hdiutil attach -nobrowse -readonly -noautoopen -mountpoint "$work/mount" "$package" >/dev/null
    soffice="$(find "$work/mount" -path '*Resources/libreoffice/LibreOffice.app/Contents/MacOS/soffice' | head -n 1)"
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

printf 'PDF Studio smoke test\n' > "$work/check.txt"
profile="$work/profile"
if [[ "$platform" == windows-* ]]; then
  profile_url="file:///$(cygpath -m "$profile")"
  input="$(cygpath -w "$work/check.txt")"
  out="$(cygpath -w "$work/out")"
else
  profile_url="file://$profile"
  input="$work/check.txt"
  out="$work/out"
fi
"$soffice" "-env:UserInstallation=$profile_url" --headless --norestore --nolockcheck \
  --convert-to pdf --outdir "$out" "$input"
if ! head -c 5 "$work/out/check.pdf" | grep -q '%PDF-'; then
  echo "The bundled LibreOffice did not produce a PDF." >&2
  exit 1
fi
echo "The bundled LibreOffice converted a file to PDF."
