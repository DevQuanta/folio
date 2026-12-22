#!/usr/bin/env bash
# Build the editor bundle and vendor third-party assets. Idempotent.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "→ Python dependencies (uv sync)"
uv sync

echo "→ Editor dependencies (npm install)"
( cd editor && npm install --no-audit --no-fund )

echo "→ Building editor bundle"
( cd editor && npm run build )

echo "→ Vendoring KaTeX and Mermaid"
mkdir -p static/vendor/katex/contrib static/vendor/katex/fonts static/vendor/mermaid
cp editor/node_modules/katex/dist/katex.min.css static/vendor/katex/
cp editor/node_modules/katex/dist/katex.min.js static/vendor/katex/
cp editor/node_modules/katex/dist/contrib/auto-render.min.js static/vendor/katex/contrib/
cp -r editor/node_modules/katex/dist/fonts/. static/vendor/katex/fonts/
cp editor/node_modules/mermaid/dist/mermaid.min.js static/vendor/mermaid/

echo "✓ Setup complete. Run ./run.sh"
