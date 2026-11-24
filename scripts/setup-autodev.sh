#!/usr/bin/env bash
set -euo pipefail

REPO="Mimmmooo/pdf-tools"

if ! command -v gh >/dev/null 2>&1; then
  sudo apt-get update
  sudo apt-get install -y gh
fi

if ! gh auth status >/dev/null 2>&1; then
  gh auth login
fi

read -rsp "OpenAI API key (input hidden): " OPENAI_API_KEY
printf '\n'
if [[ -z "$OPENAI_API_KEY" ]]; then
  echo "ERROR: OpenAI API key cannot be empty." >&2
  exit 1
fi
printf '%s' "$OPENAI_API_KEY" | gh secret set OPENAI_API_KEY --repo "$REPO"
unset OPENAI_API_KEY

gh workflow enable autodev.yml --repo "$REPO"
gh workflow run autodev.yml --repo "$REPO"

cat <<'EOF'
PDF Studio automatic development is enabled.
Schedule: every hour at minute 7 UTC (GitHub may delay scheduled runs).
Run once now: gh workflow run autodev.yml --repo Mimmmooo/pdf-tools
Pause:        gh workflow disable autodev.yml --repo Mimmmooo/pdf-tools
Resume:       gh workflow enable autodev.yml --repo Mimmmooo/pdf-tools
Status:       gh run list --workflow autodev.yml --repo Mimmmooo/pdf-tools --limit 5
Each run uses separately billed OpenAI API usage.
EOF
