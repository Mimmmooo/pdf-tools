#!/usr/bin/env bash
# Create a GitHub release (if it does not exist yet) and upload files to it, replacing files of
# the same name. A new release is not marked "latest" yet: the release workflow does that once
# every file is there, because installed apps look for updates in the latest release. Needs GITHUB_TOKEN and GITHUB_REPOSITORY; uses curl and node only.
#
#   scripts/github-release.sh <tag> <title> <notes file> <file>...
set -euo pipefail

tag="${1:?tag}"
title="${2:?title}"
notes="${3:?notes file}"
shift 3
api="https://api.github.com/repos/$GITHUB_REPOSITORY"
auth=(-H "Authorization: Bearer $GITHUB_TOKEN" -H "Accept: application/vnd.github+json")

json() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const v=JSON.parse(s);console.log($1)})"; }

release="$(curl -fsS "${auth[@]}" "$api/releases/tags/$tag" 2>/dev/null || true)"
if [[ -z "$release" ]]; then
  body="$(TAG="$tag" TITLE="$title" NOTES="$notes" node -e "
    const fs=require('fs');
    console.log(JSON.stringify({tag_name:process.env.TAG,name:process.env.TITLE,
      body:fs.readFileSync(process.env.NOTES,'utf8'),draft:false,prerelease:false,make_latest:'false'}))")"
  if release="$(curl -fsS "${auth[@]}" -X POST "$api/releases" -d "$body")"; then
    echo "Created release $tag"
  else
    # The job of another system created it at the same moment.
    sleep 5
    release="$(curl -fsS --retry 5 --retry-all-errors "${auth[@]}" "$api/releases/tags/$tag")"
  fi
fi
id="$(printf '%s' "$release" | json 'v.id')"

for file in "$@"; do
  name="$(basename "$file" | tr ' ' '.')"
  existing="$(curl -fsS "${auth[@]}" "$api/releases/$id/assets?per_page=100" |
    NAME="$name" json "(v.find(a=>a.name===process.env.NAME)||{}).id||''")"
  if [[ -n "$existing" ]]; then
    curl -fsS "${auth[@]}" -X DELETE "$api/releases/assets/$existing" >/dev/null
  fi
  curl -fsS "${auth[@]}" -H "Content-Type: application/octet-stream" --data-binary @"$file" \
    "https://uploads.github.com/repos/$GITHUB_REPOSITORY/releases/$id/assets?name=$name" >/dev/null
  echo "Uploaded $name"
done
