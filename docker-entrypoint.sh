#!/bin/sh
# Volumes mount root-owned; make /data writable by the app user, then drop root.
set -e
if [ "$(id -u)" = "0" ]; then
  mkdir -p /data/state /data/library
  chown -R node:node /data
  exec gosu node "$@"
fi
exec "$@"
