#!/bin/sh
export TMPDIR="${XDG_RUNTIME_DIR:-/tmp}/app/${FLATPAK_ID:-com.reit.launcher}"
mkdir -p "$TMPDIR"
EXTRA_FLAGS=""
if [ "$(id -u)" = "0" ]; then
  EXTRA_FLAGS="--no-sandbox"
fi
if command -v zypak-wrapper >/dev/null 2>&1 && [ "$(id -u)" != "0" ]; then
  exec zypak-wrapper /app/reit-launcher/reit-launcher $EXTRA_FLAGS "$@"
fi
exec /app/reit-launcher/reit-launcher $EXTRA_FLAGS "$@"
