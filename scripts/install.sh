#!/usr/bin/env bash
set -euo pipefail
REPO="Mimmmooo/pdf-tools"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
ARCH="$(dpkg --print-architecture 2>/dev/null || uname -m)"
case "$ARCH" in
  amd64|x86_64) ASSET_ARCH="amd64" ;;
  arm64|aarch64) ASSET_ARCH="arm64" ;;
  *) echo "ERROR: Unsupported architecture: $ARCH" >&2; exit 1 ;;
esac
if ! command -v gh >/dev/null 2>&1; then
  echo "ERROR: GitHub CLI is required for this private repository's release downloads." >&2
  echo "Install gh and authenticate with: gh auth login" >&2
  exit 1
fi
if ! gh auth status >/dev/null 2>&1; then
  echo "ERROR: Authenticate first with: gh auth login" >&2
  exit 1
fi
gh api "repos/$REPO/releases/latest" > "$TMP_DIR/release.json"
ASSET_URL="$(python3 - "$TMP_DIR/release.json" "$ASSET_ARCH" <<'PY'
import json, sys
release = json.load(open(sys.argv[1], encoding="utf-8"))
matches = [a for a in release.get("assets", []) if a["name"].endswith(".deb") and sys.argv[2] in a["name"]]
if not matches:
    raise SystemExit("No matching .deb asset found in the latest release.")
print(matches[0]["url"])
PY
)"
gh api "$ASSET_URL" -H "Accept: application/octet-stream" > "$TMP_DIR/pdf-studio.deb"
sudo apt-get install -y "$TMP_DIR/pdf-studio.deb"
echo "PDF Studio installed. Launch with: pdf-studio"
