#!/usr/bin/env bash
# Backs up a NATIVE install (made by infra/install.sh): the database, the uploaded files (handouts, sound
# clips, portraits), and the configuration (/etc/vtt/vtt.env, which holds the secrets). Recorded audio is
# large, so it is only included with --audio (transcripts and summaries are in the database).
#
#   sudo infra/backup-native.sh [--audio] [--to <folder>] [--keep N]      default folder: ./backups
#   sudo infra/backup-native.sh --schedule daily|weekly|off [--to <folder>] [--keep N] [--audio]
#
# --keep N deletes all but the newest N backups in the folder after a good run. --schedule runs it at 04:00
# daily or on Sundays via /etc/cron.d/vtt-backup, keeping 4 unless --keep says otherwise; output goes to the
# journal (vtt-backup).
#
# The result is one folder per run, named vtt-backup-<date>-<time>, mode 700 (it holds secrets); copy it
# somewhere other than this machine. Restore with infra/restore-native.sh <that folder>. The folder has the
# same shape as the Compose bundle's backup.sh makes (the config file differs).
#
# The database is read through DATABASE_URL from the env file, so any user who can read it may run this;
# reading the uploads and recordings needs the service user or root, which is why `sudo` is shown.
# VTT_ENV_FILE overrides the env file path (/etc/vtt/vtt.env).
set -euo pipefail

ENV_FILE="${VTT_ENV_FILE:-/etc/vtt/vtt.env}"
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
    -h | --help) sed -n 2,20p "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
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

[[ -r $ENV_FILE ]] || { echo "cannot read $ENV_FILE: is this a native install, and are you root?" >&2; exit 1; }
env_value() { grep -E "^$1=" "$ENV_FILE" | head -1 | cut -d= -f2- || true; }
db=$(env_value DATABASE_URL)
media=$(env_value MEDIA_DIR)
recordings=$(env_value RECORDINGS_DIR)
[[ -n $db ]] || { echo "DATABASE_URL is not set in $ENV_FILE" >&2; exit 1; }
command -v pg_dump >/dev/null || { echo "pg_dump not found: install postgresql-client" >&2; exit 1; }

stamp=$(date +%Y%m%d-%H%M%S)
final="$dest/vtt-backup-$stamp"
# Written under a .partial name and renamed at the end, so a run that fails never looks like a complete backup
# (and --keep never counts one).
out="$final.partial"
umask 077
mkdir -p "$out/config"
echo "Backing up to $final"

echo "  database…"
pg_dump --no-owner "$db" | gzip > "$out/database.sql.gz"
if ! [[ -s $out/database.sql.gz ]] || ! gzip -t "$out/database.sql.gz"; then
  echo "the database dump is empty or damaged; stopping" >&2
  exit 1
fi

echo "  uploaded files…"
if [[ -n $media && -d $media ]]; then
  tar -C "$media" -cz . > "$out/media.tar.gz"
else
  tar -cz -T /dev/null > "$out/media.tar.gz"   # nothing uploaded yet: an empty archive keeps the folder complete
fi

if ((audio)); then
  if [[ -n $recordings && -d $recordings ]]; then
    echo "  recorded audio (this can be large)…"
    tar -C "$recordings" -cz . > "$out/recordings.tar.gz"
  else
    echo "  recorded audio: RECORDINGS_DIR is not set or missing, skipped" >&2
    audio=0
  fi
fi

echo "  configuration (contains secrets)…"
cp "$ENV_FILE" "$out/config/vtt.env"

{
  echo "VTT Chat App backup (native install)"
  echo "made:     $(date -u +%FT%TZ)"
  echo "audio:    $([[ $audio -eq 1 ]] && echo included || echo "not included")"
  echo "contents: database.sql.gz, media.tar.gz$([[ $audio -eq 1 ]] && echo ', recordings.tar.gz'), config/vtt.env"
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
