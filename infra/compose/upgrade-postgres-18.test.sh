#!/usr/bin/env bash
# Runs upgrade-postgres-18.sh against a throwaway Postgres 17 volume (never a real instance). Needs Docker, pulls the
# postgres:17-alpine and postgres:18-alpine images, and takes about a minute, so it only runs when asked:
#
#   VTT_DOCKER_TESTS=1 ./upgrade-postgres-18.test.sh
set -euo pipefail
[[ ${VTT_DOCKER_TESTS:-} == 1 ]] || { echo "skipped (set VTT_DOCKER_TESTS=1 to run; it needs Docker)"; exit 0; }
here=$(cd "$(dirname "$0")" && pwd)
fail() { echo "FAIL: $*" >&2; exit 1; }
project=vtttest$$
tmp=$(mktemp -d)
cleanup() {
  (cd "$tmp" 2>/dev/null && COMPOSE_PROJECT_NAME=$project docker compose down -v >/dev/null 2>&1) || true
  docker rm -f "$project-seed" "$project-postgres17-upgrade" >/dev/null 2>&1 || true
  docker volume rm "${project}_postgres-data" "${project}_postgres18-data" >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT
cp "$here/compose.yml" "$here/upgrade-postgres-18.sh" "$tmp/"
(umask 077; printf 'POSTGRES_PASSWORD=testpass\nSITE_ADDRESS=localhost\nVALKEY_HOST_PORT=%s\n' "$((30000 + RANDOM % 20000))" > "$tmp/.env")
export COMPOSE_PROJECT_NAME=$project

# An "old instance": Postgres 17 with a schema_migrations table and some rows, in the volume the old compose.yml used.
docker volume create "${project}_postgres-data" >/dev/null
docker run -d --name "$project-seed" -e POSTGRES_USER=vtt -e POSTGRES_PASSWORD=testpass -e POSTGRES_DB=vtt \
  -v "${project}_postgres-data":/var/lib/postgresql/data postgres:17-alpine >/dev/null
for _ in $(seq 1 60); do docker exec "$project-seed" pg_isready -U vtt -d vtt >/dev/null 2>&1 && break; sleep 1; done
docker exec -i "$project-seed" psql -U vtt -d vtt -v ON_ERROR_STOP=1 -q >/dev/null <<'SQL'
CREATE TABLE schema_migrations (name text PRIMARY KEY);
CREATE TABLE users (id int PRIMARY KEY);
CREATE TABLE campaigns (id int PRIMARY KEY);
CREATE TABLE recordings (id int PRIMARY KEY);
INSERT INTO schema_migrations VALUES ('0001_init');
INSERT INTO users SELECT generate_series(1, 5);
INSERT INTO campaigns SELECT generate_series(1, 2);
INSERT INTO recordings SELECT generate_series(1, 7);
SQL
docker stop "$project-seed" >/dev/null; docker rm "$project-seed" >/dev/null

cd "$tmp"
# Nothing to do on a second run, and --if-needed is quiet.
./upgrade-postgres-18.sh --no-start >"$tmp/out.txt" 2>&1 || { cat "$tmp/out.txt"; fail "the upgrade failed"; }
grep -q "Done. The database is on Postgres 18 (5 2 7" "$tmp/out.txt" || { cat "$tmp/out.txt"; fail "the counts were not carried over"; }
now=$(docker compose exec -T postgres psql -U vtt -d vtt -Atc "SELECT (SELECT count(*) FROM users) || ' ' || (SELECT count(*) FROM campaigns) || ' ' || (SELECT count(*) FROM recordings)")
[[ $now == "5 2 7" ]] || fail "the restored database holds '$now'"
docker compose exec -T postgres psql -U vtt -d vtt -Atc 'SHOW server_version' | grep -q '^18' || fail "not running Postgres 18"
docker volume inspect "${project}_postgres-data" >/dev/null || fail "the old volume must be kept"
[[ -s $(ls backups/*/database.sql.gz) ]] || fail "the dump must be kept"
[[ -z $(./upgrade-postgres-18.sh --if-needed --no-start) ]] || fail "--if-needed should be silent once upgraded"
echo "upgrade-postgres-18.sh: all checks passed"
