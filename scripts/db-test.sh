#!/usr/bin/env bash
# One-command local DB test: scratch Postgres 16 in Docker, all migrations, both RLS test files.
# No host port is published; everything goes through `docker exec`.
set -euo pipefail
export MSYS_NO_PATHCONV=1

cd "$(dirname "$0")/.."
NAME=rwa-db-test
KEEP=0
[ "${1:-}" = "--keep" ] && KEEP=1   # --keep: migrate rwa_test, leave the container running, skip the tests

cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
[ "$KEEP" = 1 ] || trap cleanup EXIT
cleanup  # remove a stale container from a crashed run

docker run -d --name "$NAME" -e POSTGRES_PASSWORD=x postgres:16 >/dev/null

# The image starts a temporary socket-only server during init, then restarts.
# A TCP connection only works once the final server is up.
for _ in $(seq 1 60); do
  if docker exec "$NAME" psql -h 127.0.0.1 -U postgres -tAc 'select 1' >/dev/null 2>&1; then
    ready=1; break
  fi
  sleep 1
done
[ "${ready:-0}" = 1 ] || { echo "Postgres did not become ready" >&2; docker logs "$NAME" >&2; exit 1; }

run_sql() { # run_sql <db> <file>
  docker exec -i "$NAME" psql -q -U postgres -d "$1" -v ON_ERROR_STOP=1 < "$2"
}

prepare_db() { # prepare_db <db>
  docker exec "$NAME" createdb -U postgres "$1"
  run_sql "$1" supabase/tests/auth-stub.sql
  for f in supabase/migrations/*.sql; do
    echo "[$1] $f"
    run_sql "$1" "$f"
  done
}

prepare_db rwa_test
if [ "$KEEP" = 1 ]; then
  echo "Kept container $NAME with migrated database rwa_test (remove with: docker rm -f $NAME)"
  exit 0
fi
echo "== rls-smoke.sql =="
run_sql rwa_test supabase/tests/rls-smoke.sql

prepare_db rwa_admin_test
echo "== rls-admin.sql =="
run_sql rwa_admin_test supabase/tests/rls-admin.sql

echo "DB TESTS PASSED"
