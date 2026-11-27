#!/bin/sh
set -eu
export PATH="/usr/lib/postgresql/15/bin:$PATH"
export BACKEND_PORT="${PORT:-10000}"
# The database belongs only to this disposable container and listens on a private Unix socket.
if [ ! -s /tmp/lab-db/PG_VERSION ]; then initdb -D /tmp/lab-db --auth-local=trust --auth-host=reject >/dev/null; fi
pg_ctl -D /tmp/lab-db -o "-c listen_addresses='' -c unix_socket_directories=/tmp/lab-socket -c shared_buffers=16MB -c max_connections=20" -w start
export DATABASE_URL='postgresql://postgres@localhost/postgres?host=/tmp/lab-socket&connection_limit=3'
node node_modules/prisma/build/index.js migrate deploy
node sample.cjs
exec node dist/main.js
