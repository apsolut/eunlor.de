#!/bin/sh
set -e
mkdir -p /app/runs /app/data
if [ "$(id -u)" = "0" ]; then
  # Do not chown bind-mounted host directories — that made host CLI writes
  # hit EACCES after compose up. Make them writable by both the host user
  # and UID 1001, then drop privileges.
  chmod -R a+rwX /app/runs /app/data 2>/dev/null || true
  if command -v setpriv >/dev/null 2>&1; then
    exec setpriv --reuid=1001 --regid=1001 --clear-groups -- "$@"
  fi
  if command -v runuser >/dev/null 2>&1; then
    exec runuser -u eunlor -- "$@"
  fi
  echo "entrypoint: cannot drop privileges; running as root" >&2
fi
exec "$@"
