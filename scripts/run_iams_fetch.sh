#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
source "$ROOT/scripts/load_local_env.sh"
cd "$ROOT"
exec "$CONDA_PYTHON" -u "$ROOT/auto_fetch.py" "$@"
