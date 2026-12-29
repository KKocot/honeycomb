#!/usr/bin/env bash
# Uzycie: setup.sh [workspace], bez argumentu instaluje cale monorepo.
set -euo pipefail

bash .github/scripts/apply.sh
unset IN_PATCH

corepack enable
corepack install

args=(--frozen-lockfile --ignore-scripts)
if [[ -n "${1:-}" ]]; then
  args+=(--filter "$1")
fi
pnpm install "${args[@]}"
