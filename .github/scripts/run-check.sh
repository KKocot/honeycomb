#!/usr/bin/env bash
# Uzycie: run-check.sh <sprawdzenie> <cel albo -> <komenda> [argumenty...]
set -uo pipefail

check="$1"
target="$2"
shift 2

out="$RUNNER_TEMP/out"
mkdir -p "$out"
log="$(mktemp)"
started=$SECONDS

"$@" 2>&1 | tee "$log"
code=${PIPESTATUS[0]}

status=PASS
note=""
if ((code != 0)); then
  status=FAIL
  note="kod $code"
fi
printf '%s\t%s\t%s\t%s\t%s\n' "$check" "$target" "$status" "$((SECONDS - started))" "$note" \
  >>"$out/$OUT_KEY.tsv"

if ((code != 0)); then
  {
    printf '\n#### %s: %s\n\n~~~~text\n' "$check" "$target"
    sed 's/\x1b\[[0-9;]*m//g' "$log" | tail -n 80 | tail -c 8000
    printf '\n~~~~\n'
  } >>"$out/$OUT_KEY.md"
fi

exit "$code"
