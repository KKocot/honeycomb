#!/usr/bin/env bash
# Uzycie: DEMO=<workspace> PORT=<port z playwright.config> READY_PATH=<sciezka> e2e.sh
set -uo pipefail

app_dir="apps/$DEMO"
server_log="$RUNNER_TEMP/server.log"
export PLAYWRIGHT_JSON_OUTPUT_NAME="$RUNNER_TEMP/e2e.json"

if ! grep -q "baseURL: \"http://localhost:$PORT\"" "$app_dir/playwright.config.ts"; then
  echo "::error::port $PORT nie zgadza sie z baseURL w $app_dir/playwright.config.ts"
  exit 1
fi

# setsid daje serwerowi osobna grupe procesow, bo pnpm uruchamia go jako proces potomny.
(cd "$app_dir" && exec setsid pnpm run dev) >"$server_log" 2>&1 &
server=$!
trap 'kill -KILL -- "-$server" 2>/dev/null' EXIT

show_server_log() {
  echo "--- log serwera $DEMO ---"
  tail -n 60 "$server_log"
}

ready=0
for _ in $(seq 1 120); do
  if curl -fsSL -m 30 -o /dev/null "http://localhost:$PORT$READY_PATH" 2>/dev/null; then
    ready=1
    break
  fi
  kill -0 "$server" 2>/dev/null || break
  sleep 1
done
if ((ready == 0)); then
  echo "::error::serwer $DEMO nie odpowiedzial pod http://localhost:$PORT$READY_PATH"
  show_server_log
  exit 1
fi

(cd "$app_dir" && pnpm exec playwright test --reporter=list,json)
code=$?
((code == 0)) || show_server_log
exit "$code"
