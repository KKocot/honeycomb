#!/usr/bin/env bash
# Naklada na checkout patch z inputu (IN_PATCH) i pliki z artefaktu joba deps.
set -euo pipefail

if [[ -n "${IN_PATCH:-}" ]]; then
  patch_file="$RUNNER_TEMP/input.patch"
  printf '%s' "$IN_PATCH" | base64 -d | gzip -dc >"$patch_file"
  if [[ ! -s "$patch_file" ]]; then
    echo "::error::patch po rozpakowaniu jest pusty"
    exit 1
  fi
  git apply --whitespace=nowarn "$patch_file"
  git status --short
fi

deps_dir="$RUNNER_TEMP/deps"
if [[ -d "$deps_dir" ]]; then
  for file in "$deps_dir"/package.json "$deps_dir"/pnpm-lock.yaml \
    "$deps_dir"/apps/*/package.json "$deps_dir"/packages/*/package.json; do
    cp "$file" "./${file#"$deps_dir"/}"
  done
fi
