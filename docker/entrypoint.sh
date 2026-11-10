#!/bin/sh
set -e
mkdir -p /app/runs /app/data
if [ "$(id -u)" = "0" ]; then
  chown -R eunlor:eunlor /app/runs /app/data 2>/dev/null || true
  if command -v setpriv >/dev/null 2>&1; then
    exec setpriv --reuid=1001 --regid=1001 --clear-groups -- "$@"
  fi
  if command -v runuser >/dev/null 2>&1; then
    exec runuser -u eunlor -- "$@"
  fi
  echo "entrypoint: cannot drop privileges; running as root" >&2
fi
exec "$@"
