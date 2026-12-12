#!/usr/bin/env bash
# Tests backup-native.sh's --keep pruning and its refusals, with a stand-in pg_dump (no database, no root):
#   ./backup-native.test.sh
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
fail() { echo "FAIL: $*" >&2; exit 1; }
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
mkdir -p "$t/bin" "$t/media" "$t/b"
echo hello > "$t/media/a"
printf '#!/bin/sh\necho "-- dump"\n' > "$t/bin/pg_dump"; chmod +x "$t/bin/pg_dump"
printf 'DATABASE_URL=postgres://x\nMEDIA_DIR=%s/media\n' "$t" > "$t/vtt.env"
run() { VTT_ENV_FILE="$t/vtt.env" PATH="$t/bin:$PATH" bash "$here/backup-native.sh" "$@"; }

# Older backups and a folder a failed run left behind; --keep 2 keeps the new one and the newest old one.
mkdir "$t/b/vtt-backup-20260101-040000" "$t/b/vtt-backup-20260108-040000" "$t/b/vtt-backup-20260115-040000.partial"
run --to "$t/b" --keep 2 > /dev/null || fail "backup run"
mapfile -t left < <(cd "$t/b" && ls -1)
((${#left[@]} == 2)) || fail "kept ${#left[@]}: ${left[*]}"
[[ ${left[0]} == vtt-backup-20260108-040000 ]] || fail "kept the wrong old backup: ${left[0]}"
[[ ${left[1]} != *.partial && -s $t/b/${left[1]}/database.sql.gz && -s $t/b/${left[1]}/media.tar.gz ]] || fail "new backup incomplete"

# Without --keep nothing is removed.
run --to "$t/b" > /dev/null || fail "second run"
(( $(ls -1 "$t/b" | wc -l) >= 2 )) || fail "a run without --keep removed something"

# Bad values are refused before anything is written.
! run --to "$t/b" --keep 0 2> /dev/null || fail "--keep 0 accepted"
! run --to "$t/b" --keep x 2> /dev/null || fail "--keep x accepted"
! run --schedule hourly 2> /dev/null || fail "--schedule hourly accepted"
echo "backup-native.test.sh: all passed"
