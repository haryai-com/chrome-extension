#!/bin/sh
# The browser check: Chrome in a throwaway headless profile, deleted after.
# Uses the key only for GET /v1/models (free); every paid call is mocked with
# a fake key. Needs Google Chrome and a playwright-core checkout.
set -e
here=$(cd "$(dirname "$0")" && pwd)
: "${PLAYWRIGHT:=$HOME/hongqiao/haryai-geo/n8n-nodes-haryai/node_modules/playwright-core/index.mjs}"
: "${KEY_FILE:=$HOME/.config/haryai/docs-screenshots.key}"
profile=$(mktemp -d); shots=$(mktemp -d); web=$(mktemp -d)
cp "$here/../icons/icon-128.png" "$web/p.png"
(cd "$web" && exec python3 -m http.server 8765 --bind 127.0.0.1 >/dev/null 2>&1) & server=$!
trap 'kill $server 2>/dev/null; rm -rf "$profile" "$web"' EXIT
sleep 1
PLAYWRIGHT="$PLAYWRIGHT" HARYAI_KEY="$(cat "$KEY_FILE")" node "$here/browser.mjs" "$profile" "$shots" "http://127.0.0.1:8765/p.png"
echo "screenshots: $shots"
