#!/usr/bin/env bash
# Starter en lokal webserver for Inspera-skallet.
# Bruk: tools/serve.sh [port]     (standard: 8765)
set -euo pipefail
cd "$(dirname "$0")/.."
PORT="${1:-8765}"
python3 tools/validate.py --all > /dev/null || echo "Advarsel: noen eksamener har valideringsfeil (kjør python3 tools/validate.py --all)"
echo "Inspera-skall kjører på:  http://localhost:${PORT}/shell/"
echo "Stopp med Ctrl+C."
exec python3 -m http.server "${PORT}" --bind 127.0.0.1
