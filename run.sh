#!/usr/bin/env bash
# Serve Folio. Builds the editor bundle on first run if it is missing.
set -euo pipefail
cd "$(dirname "$0")"
unset VIRTUAL_ENV 2>/dev/null || true

if [ ! -f static/js/editor.bundle.js ] || [ ! -f static/vendor/katex/katex.min.js ]; then
    ./scripts/setup.sh
fi

host="${FOLIO_HOST:-127.0.0.1}"
port="${FOLIO_PORT:-8765}"
exec uv run uvicorn app.main:app --host "$host" --port "$port" "$@"
