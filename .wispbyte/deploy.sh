#!/bin/sh
set -eu

SCRIPT_DIR="$(CDPATH= cd "$(dirname "$0")" && pwd)"
PROJECT_ROOT="$(CDPATH= cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_ROOT"

RELEASE_MARKER="lunar-wispbyte-bind-check-20261216"

printf '\n[Wispbyte] Lunar deployment verification: %s\n' "$RELEASE_MARKER"
printf '[Wispbyte] Node: '
node --version

if [ ! -f "src/server.js" ] || [ ! -f "static/index.html" ]; then
  echo "[Wispbyte] ERROR: Expected Lunar source files are missing." >&2
  exit 1
fi

if ! grep -Fq "const RELEASE_MARKER = \"$RELEASE_MARKER\";" src/server.js; then
  echo "[Wispbyte] ERROR: This deployment does not contain the latest server release marker." >&2
  exit 1
fi

if ! grep -Fq 'server.listen(PORT, "0.0.0.0", () =>' src/server.js; then
  echo "[Wispbyte] ERROR: The server is not configured to bind to 0.0.0.0." >&2
  exit 1
fi

node --check src/server.js

printf '[Wispbyte] Verified source revision: %s\n' "$RELEASE_MARKER"
printf '[Wispbyte] Server syntax check passed. Starting Lunar with the host-assigned PORT next.\n\n'
