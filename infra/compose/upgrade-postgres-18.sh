#!/usr/bin/env bash
# Moves this instance's database from Postgres 17 to 18 (0.7.0). Postgres 18's image keeps its data in a different place
# and a different volume layout, so the data cannot just be re-used: it is dumped from the old volume and restored into a
# new one. The old volume is NOT touched or deleted, so going back is possible until you remove it yourself.
#
#   ./upgrade-postgres-18.sh [--if-needed] [--no-start]
#
#   --if-needed   do nothing (exit 0, quietly) unless an old Postgres 17 volume exists and no 18 database does yet.
#                 The installer (get.sh) calls it this way on every update, so an update is safe to repeat.
#   --no-start    leave the services stopped at the end (the installer starts them next); otherwise step 5 starts them.
#
# What it does, in order, stopping at the first thing that looks wrong:
#   1. stops the services that use the database;
#   2. starts the OLD Postgres 17 on the OLD volume, and dumps the database to a file in ./backups (mode 700), refusing an
#      empty or schema-less dump;
#   3. starts Postgres 18 on a NEW volume and restores the dump into it;
#   4. checks the number of accounts, campaigns and recordings is the same on both sides;
#   5. starts everything (unless --no-start).
set -euo pipefail
cd "$(dirname "$0")"

if_needed=0
no_start=0
while (($#)); do
  case $1 in
    --if-needed) if_needed=1 ;;
    --no-start) no_start=1 ;;
    -h | --help) sed -n 2,20p "$0"; exit 0 ;;
    *) echo "unknown option $1 (try --help)" >&2; exit 2 ;;
  esac
  shift
done

project=${COMPOSE_PROJECT_NAME:-vtt}
old_volume="${project}_postgres-data"
new_volume="${project}_postgres18-data"
old_name="${project}-postgres17-upgrade"

have_volume() { docker volume inspect "$1" >/dev/null 2>&1; }

if ! have_volume "$old_volume"; then
  ((if_needed)) && exit 0
  echo "no Postgres 17 data ($old_volume) here: nothing to upgrade (a fresh install already uses 18)" >&2
  exit 0
fi
# A new volume that already holds a database means this was done before.
if have_volume "$new_volume" && docker run --rm -v "$new_volume":/var/lib/postgresql alpine sh -c 'ls /var/lib/postgresql/18/docker/PG_VERSION' >/dev/null 2>&1; then
  ((if_needed)) && exit 0
  echo "Postgres 18 data already exists ($new_volume): nothing to do. The old volume $old_volume can be removed once you are happy." >&2
  exit 0
fi
[[ -f .env ]] || { echo "no .env here: run this from the infra/compose folder of an installed instance" >&2; exit 1; }

dump_dir=./backups/postgres-17-before-18-$(date +%Y%m%d-%H%M%S)
(umask 077; mkdir -p "$dump_dir")
dump="$dump_dir/database.sql.gz"

counts() { # users, campaigns, recordings, as one line, from the container named $1
  docker exec -i "$1" psql -U vtt -d vtt -Atc \
    "SELECT (SELECT count(*) FROM users) || ' ' || (SELECT count(*) FROM campaigns) || ' ' || (SELECT count(*) FROM recordings)"
}
cleanup() { docker rm -f "$old_name" >/dev/null 2>&1 || true; }

echo "1/5 Stopping the services that use the database, and the old Postgres itself…"
docker compose stop backend worker egress >/dev/null 2>&1 || true
# The old Postgres must be stopped too: a second server on the same data directory (the one started below to dump it)
# is exactly what a database must never have. The compose service is named `postgres` in both versions, so this stops it.
# Found by its compose labels rather than by parsing this folder's compose.yml (which already describes Postgres 18).
docker ps -q --filter "label=com.docker.compose.project=$project" --filter "label=com.docker.compose.service=postgres" |
  xargs -r docker stop >/dev/null
failed() {
  echo "The database was NOT changed. The services are stopped; fix what is said above, then run the installer again (it is safe to repeat)." >&2
}
# shellcheck disable=SC2154 # rc is set inside the trap string
trap 'rc=$?; cleanup; [[ $rc -eq 0 ]] || failed' EXIT

echo "2/5 Dumping the Postgres 17 database to $dump (the old volume is only read)…"
docker run -d --name "$old_name" -v "$old_volume":/var/lib/postgresql/data postgres:17-alpine >/dev/null
for _ in $(seq 1 60); do docker exec "$old_name" pg_isready -U vtt -d vtt >/dev/null 2>&1 && break; sleep 1; done
docker exec "$old_name" pg_isready -U vtt -d vtt >/dev/null 2>&1 || { echo "the old database did not start; nothing was changed" >&2; exit 1; }
before=$(counts "$old_name")
docker exec "$old_name" pg_dump -U vtt -d vtt --no-owner | gzip > "$dump"
# grep -c reads to the end; `grep -q` would stop early and, with pipefail, a long dump would then look like a failure.
if [[ ! -s $dump ]] || [[ $(gunzip -c "$dump" | grep -c 'CREATE TABLE.*schema_migrations' || true) -lt 1 ]]; then
  echo "the dump is empty or has no schema; stopping. Nothing was changed." >&2
  exit 1
fi
cleanup

echo "3/5 Starting Postgres 18 on a new volume and restoring…"
docker compose up -d --wait postgres valkey >/dev/null 2>&1 || { echo "Postgres 18 did not start; the old volume is untouched" >&2; exit 1; }
gunzip -c "$dump" | docker compose exec -T postgres psql -U vtt -d vtt -v ON_ERROR_STOP=1 -q >/dev/null

echo "4/5 Checking the restored data…"
after=$(counts "$(docker compose ps -q postgres)")
if [[ $before != "$after" ]]; then
  echo "the counts differ (accounts campaigns recordings): before '$before', after '$after'." >&2
  echo "Nothing was removed. The dump is at $dump and the old volume is $old_volume." >&2
  exit 1
fi

if ((no_start)); then
  echo "5/5 Leaving the services stopped (--no-start)."
else
  echo "5/5 Starting everything…"
  docker compose up -d --wait --wait-timeout 600 --remove-orphans >/dev/null
fi
echo "Done. The database is on Postgres 18 ($after: accounts, campaigns, recordings)."
echo "The old volume $old_volume and the dump $dump are kept; remove them when you are sure (docker volume rm $old_volume)."
