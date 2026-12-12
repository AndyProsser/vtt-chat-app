#!/usr/bin/env bash
# Backs up an instance run with this Compose bundle: the database, the uploaded files (handouts, sound
# clips, portraits), and the configuration (.env and livekit.yaml, which hold the secrets). Recorded audio
# is large, so it is only included with --audio (the transcripts and summaries are in the database).
#
#   ./backup.sh [--audio] [--to <folder>] [--keep N]      default folder: ./backups
#   ./backup.sh --schedule daily|weekly|off [--to <folder>] [--keep N] [--audio]
#
# The result is one folder per run, named vtt-backup-<date>-<time>, mode 700 (it contains secrets); copy it
# somewhere other than this machine. Restore with ./restore.sh <that folder>. --keep N then deletes all but
# the newest N backups in that folder. --schedule (as root) runs it at 04:00 daily or on Sundays via
# /etc/cron.d/vtt-backup, keeping 4 unless --keep says otherwise; its output goes to the journal (vtt-backup).
set -euo pipefail
cd "$(dirname "$0")"

audio=0
dest=./backups
keep=
schedule=
while (($#)); do
  case $1 in
    --audio) audio=1 ;;
    --to) shift; dest=${1:?--to needs a folder} ;;
    --keep) shift; keep=${1:?--keep needs a number} ;;
    --schedule) shift; schedule=${1:?--schedule needs daily, weekly or off} ;;
    -h | --help) sed -n 2,13p "$0"; exit 0 ;;
    *) echo "unknown option $1 (try --help)" >&2; exit 2 ;;
  esac
  shift
done

[[ -z $keep || $keep =~ ^[1-9][0-9]*$ ]] || { echo "--keep needs a whole number of 1 or more" >&2; exit 2; }

# --schedule writes (or removes) one cron file and stops: the backup itself then runs from cron as root.
if [[ -n $schedule ]]; then
  cron=/etc/cron.d/vtt-backup
  ((EUID == 0)) || { echo "--schedule writes $cron, so run it as root (sudo)" >&2; exit 1; }
  case $schedule in
    daily) when='0 4 * * *' ;;
    weekly) when='0 4 * * 0' ;;
    off) rm -f "$cron"; echo "Scheduled backups are off."; exit 0 ;;
    *) echo "--schedule takes daily, weekly or off" >&2; exit 2 ;;
  esac
  self=$(readlink -f "$0")
  target=$(realpath -m -- "$dest")
  args=(--to "$target" --keep "${keep:-4}")
  ((audio)) && args+=(--audio)
  printf -v line '%q ' "$self" "${args[@]}"
  umask 022
  {
    echo "# Written by $(basename "$self") --schedule $schedule. Remove with --schedule off."
    echo "SHELL=/bin/bash"
    echo "$when root ${line}2>&1 | logger -t vtt-backup"
  } > "$cron"
  echo "Backups run $schedule at 04:00 into $target, keeping the newest ${keep:-4}."
  echo "See the last run with: journalctl -t vtt-backup -n 50"
  exit 0
fi
[[ -f .env ]] || { echo "no .env here: run this from the infra/compose folder of an installed instance" >&2; exit 1; }

stamp=$(date +%Y%m%d-%H%M%S)
final="$dest/vtt-backup-$stamp"
# Written under a .partial name and renamed at the end, so a run that fails never looks like a complete backup
# (and --keep never counts one).
out="$final.partial"
umask 077
mkdir -p "$out/config"
echo "Backing up to $final"

docker compose up -d --wait postgres >/dev/null 2>&1 || { echo "could not start the database service (is the stack installed here?)" >&2; exit 1; }
echo "  database…"
docker compose exec -T postgres pg_dump -U vtt -d vtt --no-owner | gzip > "$out/database.sql.gz"
[[ -s $out/database.sql.gz ]] || { echo "the database dump is empty; stopping" >&2; exit 1; }

# The volumes are read through throwaway containers of the services that own them. These run as root, but the services
# drop every Linux capability (compose.yml, x-hardened), and root without DAC_READ_SEARCH cannot read a file that belongs
# to another user and is private: so the copy adds back that one capability, for reading only. (Without it this step
# fails with "tar: can't open ... Permission denied" on every upload, which broke backups from 0.5.2.)
echo "  uploaded files…"
docker compose run --rm --no-deps -T --user 0 --cap-add DAC_READ_SEARCH --entrypoint sh backend -c 'tar -C /data/media -cz .' > "$out/media.tar.gz" 2> >(grep -v '^ Container ' >&2)

if ((audio)); then
  echo "  recorded audio (this can be large)…"
  docker compose --profile records run --rm --no-deps -T --user 0 --cap-add DAC_READ_SEARCH --entrypoint sh worker -c 'tar -C /out -cz .' > "$out/recordings.tar.gz" 2> >(grep -v '^ Container ' >&2)
fi

echo "  configuration (contains secrets)…"
cp .env "$out/config/.env"
[[ -f livekit.yaml ]] && cp livekit.yaml "$out/config/livekit.yaml"

{
  echo "VTT Chat App backup"
  echo "made:     $(date -u +%FT%TZ)"
  echo "commit:   $(git -C ../.. rev-parse --short HEAD 2>/dev/null || echo unknown)"
  echo "images:   $(sed -n 's/^VTT_VERSION=//p' .env | head -1)"
  echo "schema:   $(docker compose exec -T postgres psql -U vtt -d vtt -Atc 'select max(name) from schema_migrations' 2>/dev/null || echo unknown)"
  echo "audio:    $([[ $audio -eq 1 ]] && echo included || echo "not included")"
  echo "contents: database.sql.gz, media.tar.gz$([[ $audio -eq 1 ]] && echo ', recordings.tar.gz'), config/"
} > "$out/MANIFEST.txt"
mv "$out" "$final"
out=$final
du -sh "$out"/* | sed 's/^/  /'
if [[ -n $keep ]]; then
  # Newest first by name (the names are timestamps); everything past the first $keep goes, and any
  # .partial folder an earlier failed run left behind.
  mapfile -t old < <(find "$dest" -mindepth 1 -maxdepth 1 -type d -name 'vtt-backup-*' ! -name '*.partial' | sort -r | tail -n +"$((keep + 1))")
  mapfile -t broken < <(find "$dest" -mindepth 1 -maxdepth 1 -type d -name 'vtt-backup-*.partial')
  for d in "${old[@]}" "${broken[@]}"; do
    echo "  removing old backup $(basename "$d")"
    rm -rf -- "$d"
  done
fi
echo "Done. Keep this folder off this machine; it holds your secrets."
