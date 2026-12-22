#!/usr/bin/env bash
# Tests setup.sh in a scratch copy (never touches a real .env):  ./setup.test.sh
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d); trap 'kill "${listener:-0}" 2>/dev/null || true; rm -rf "$tmp"' EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }

mkdir -p "$tmp/infra/compose" "$tmp/tauri-client"
cp "$here/setup.sh" "$tmp/infra/compose/"
printf '[workspace.package]\nversion = "0.7.3"\n' > "$tmp/tauri-client/Cargo.toml"
run() { (cd "$tmp/infra/compose" && rm -f .env livekit.yaml && env "$@" ./setup.sh localhost >/dev/null); }
val() { sed -n "s/^$1=//p" "$tmp/infra/compose/.env"; }

# no git, no override: the MAJOR.MINOR line of Cargo.toml
run; [[ $(val VTT_VERSION) == 0.7 ]] || fail "cargo line, got $(val VTT_VERSION)"
# an override (a dev build) wins
run VTT_VERSION=0.7.0-dev.2; [[ $(val VTT_VERSION) == 0.7.0-dev.2 ]] || fail "override, got $(val VTT_VERSION)"
# a git tag: release tag -> line, dev tag -> exact
git -C "$tmp" init -q && git -C "$tmp" -c user.name=t -c user.email=t@t commit -q --allow-empty -m x
git -C "$tmp" tag v0.7.3; run; [[ $(val VTT_VERSION) == 0.7 ]] || fail "release tag, got $(val VTT_VERSION)"
git -C "$tmp" -c user.name=t -c user.email=t@t commit -q --allow-empty -m y; git -C "$tmp" tag v0.8.0-dev.5
run; [[ $(val VTT_VERSION) == 0.8.0-dev.5 ]] || fail "dev tag, got $(val VTT_VERSION)"
# the log time zone: the environment wins, a bad name falls back to UTC, and the machine's own zone is the default
run VTT_TZ=Australia/Perth; [[ $(val VTT_TZ) == Australia/Perth ]] || fail "VTT_TZ override, got $(val VTT_TZ)"
run VTT_TZ=Not/AZone; [[ $(val VTT_TZ) == UTC ]] || fail "a bad zone must become UTC, got $(val VTT_TZ)"
mkdir -p "$tmp/bin"; printf '#!/bin/sh\necho Europe/Paris\n' > "$tmp/bin/timedatectl"; chmod +x "$tmp/bin/timedatectl"
if [[ -f /usr/share/zoneinfo/Europe/Paris ]]; then
  run PATH="$tmp/bin:$PATH"; [[ $(val VTT_TZ) == Europe/Paris ]] || fail "the machine's zone, got $(val VTT_TZ)"
fi
# a busy port moves the loopback ports up
if command -v ss >/dev/null && command -v python3 >/dev/null; then
  python3 -m http.server 38000 --bind 127.0.0.1 >/dev/null 2>&1 & listener=$!
  for _ in 1 2 3 4 5 6 7 8 9 10; do ss -Hltn | grep -q ':38000$' && break; sleep 0.3; done
  run BACKEND_PORT=38000 VALKEY_HOST_PORT=36379; [[ $(val BACKEND_PORT) == 38001 ]] || fail "busy backend port, got $(val BACKEND_PORT)"
  [[ $(val VALKEY_HOST_PORT) == 36379 ]] || fail "explicit valkey port kept"
fi
# secrets are not printed and the files are private
out=$(cd "$tmp/infra/compose" && rm -f .env livekit.yaml && ./setup.sh localhost)
grep -q "$(val POSTGRES_PASSWORD)" <<<"$out" && fail "a secret was printed"
[[ $(stat -c %a "$tmp/infra/compose/.env") == 600 ]] || fail ".env mode"
# voice address: an IP, a name, and auto
run_v() { (cd "$tmp/infra/compose" && rm -f .env livekit.yaml && ./setup.sh localhost "$1" >/dev/null); }
run_v 203.0.113.9; grep -q '^  node_ip: 203.0.113.9$' "$tmp/infra/compose/livekit.yaml" || fail "node_ip for an IP"
[[ $(val VOICE_ADDRESS) == 203.0.113.9 ]] || fail "VOICE_ADDRESS recorded"
run_v localhost; grep -q '^  node_ip: 127.0.0.1$' "$tmp/infra/compose/livekit.yaml" || fail "node_ip resolved from a name"
run_v auto; grep -q 'use_external_ip: true' "$tmp/infra/compose/livekit.yaml" && ! grep -q node_ip "$tmp/infra/compose/livekit.yaml" || fail "auto means STUN"
# backup and restore: the services drop every capability, so the throwaway root containers that read and write the
# volumes must add back what they need, or they cannot read other users' private files (backups broke from 0.5.2)
src="$(dirname "$0")"
grep -q 'cap_drop: \[ALL\]' "$src/compose.yml" || fail "compose.yml no longer drops capabilities: revisit the next two checks"
[[ $(grep -c -- '--cap-add DAC_READ_SEARCH' "$src/backup.sh") == 2 ]] || fail "backup.sh must add DAC_READ_SEARCH to both volume readers"
[[ $(grep -c -- '--cap-add CHOWN --cap-add DAC_OVERRIDE --cap-add FOWNER' "$src/restore.sh") == 2 ]] || fail "restore.sh must add CHOWN, DAC_OVERRIDE and FOWNER to both volume writers"
# 0.7.0: Postgres 18 and Valkey 9.1.5, and the way an instance on 17 is moved over
# 0.8.0: our own Postgres 18 Alpine image with pgvector (Recall). Alpine, so existing volumes keep their collation.
# 0.8.4: every service's logs are rotated (Docker's default keeps them forever and fills the disk)
services=$(awk '/^services:/{on=1;next} /^[a-z]/{on=0} on && /^  [a-z-]+:$/' "$src/compose.yml" | wc -l)
rotated=$(grep -c '^    logging: \*logging$' "$src/compose.yml")
[[ $services -gt 0 && $services == "$rotated" ]] || fail "every service in compose.yml must use the rotated log settings ($rotated of $services do)"
grep -q 'vtt-chat-postgres:' "$src/compose.yml" || fail "compose.yml must run the vtt-chat-postgres image (pgvector)"
grep -q '^FROM postgres:18-alpine' "$src/postgres.Dockerfile" || fail "postgres.Dockerfile must build FROM postgres:18-alpine"
grep -q '^ARG PGVECTOR_VERSION=v0\.8\.7' "$src/postgres.Dockerfile" || fail "postgres.Dockerfile must pin PGVECTOR_VERSION v0.8.7"
grep -q 'OPTFLAGS=""' "$src/postgres.Dockerfile" || fail "pgvector must be built portably (OPTFLAGS=\"\"): CI's CPU is not the server's"
grep -q 'image: vtt-chat-postgres' "$src/../../.github/workflows/images.yml" || fail "images.yml must build vtt-chat-postgres"
grep -q 'pgvector' "$src/../install.sh" || fail "the native install must install pgvector"
grep -q 'CREATE EXTENSION IF NOT EXISTS vector' "$src/../install.sh" || fail "the native install must create the vector extension as the postgres superuser"
grep -q 'postgres.Dockerfile' "$src/../dev/compose.yml" || fail "the dev database must have pgvector too (tests need it)"
awk '/^  backend:/,/^  livekit:/' "$src/compose.yml" | grep -q 'OLLAMA_URL: http://ollama:11434' || fail "the backend must know OLLAMA_URL (Recall)"
# 0.8.0: the worker indexes PDFs for Recall, so it reads uploaded files (read-only) and has pdftotext
awk '/^  worker:/,/^  caddy:/' "$src/compose.yml" | grep -q 'media:/data/media:ro' || fail "the worker must mount the media volume read-only"
awk '/^  worker:/,/^  caddy:/' "$src/compose.yml" | grep -q 'MEDIA_DIR: /data/media' || fail "the worker must be told MEDIA_DIR"
awk '/^  worker:/,/^  caddy:/' "$src/compose.yml" | grep -q "group_add: \['1000'\]" || fail "the worker must join the backend's group to read 0640 media files"
awk '/AS worker/,/^CMD/' "$src/backend.Dockerfile" | grep -q 'poppler-utils' || fail "the worker image needs poppler-utils (pdftotext)"
grep -q 'poppler-utils' "$src/../install.sh" || fail "the native install needs poppler-utils with records"
grep -q 'postgres18-data:/var/lib/postgresql\]' "$src/compose.yml" || fail "Postgres 18 needs its own volume mounted at /var/lib/postgresql (not .../data)"
grep -q 'valkey/valkey:9.1.5-alpine' "$src/compose.yml" || fail "compose.yml must pin valkey/valkey:9.1.5-alpine"
[[ $(grep -c 'TZ: ${VTT_TZ:-UTC}' "$src/compose.yml") -eq 7 ]] || fail "the seven log-only services must take their log time zone from VTT_TZ"
[[ $(grep -c '/usr/share/zoneinfo:/usr/share/zoneinfo:ro' "$src/compose.yml") -eq 7 ]] || fail "each log-only service needs the host's zone data mounted"
awk '/^  (postgres|backend|worker):/,/^  [a-z]+:$/' "$src/compose.yml" | grep -q 'VTT_TZ' && fail "postgres, the backend and the worker must stay on UTC"
grep -q 'livekit/livekit-server:${LIVEKIT_VERSION:-v1.14.1}' "$src/compose.yml" || fail "compose.yml must pin livekit-server v1.14.1"
grep -q '^LIVEKIT_VERSION="${LIVEKIT_VERSION:-1.14.1}"' "$src/../install.sh" || fail "install.sh must default LIVEKIT_VERSION to 1.14.1"
[[ -x $src/upgrade-postgres-18.sh ]] || fail "upgrade-postgres-18.sh must exist and be executable"
grep -q "the dump is empty or has no schema" "$src/upgrade-postgres-18.sh" || fail "the upgrade must refuse an empty dump"
grep -q 'docker volume rm' "$src/upgrade-postgres-18.sh" && ! grep -q 'docker volume rm "' "$src/upgrade-postgres-18.sh" || fail "the upgrade may only tell people how to remove the old volume, never do it"
grep -q 'upgrade-postgres-18.sh --if-needed --no-start' "$src/../get.sh" || fail "get.sh must run the Postgres upgrade before starting the stack"
if command -v shellcheck >/dev/null; then shellcheck "$src/upgrade-postgres-18.sh" || fail "shellcheck: upgrade-postgres-18.sh"; fi
# 0.9.1: AI without recording (profiles ai and ai-remote): the worker, the local models only in `ai`, never Egress
grep -q 'FEATURE_AI: ${FEATURE_AI:-}' "$src/compose.yml" || fail "the backend must be given FEATURE_AI"
grep -q 'FEATURE_RECORDING: ${FEATURE_RECORDING:-}' "$src/compose.yml" || fail "the backend must be given FEATURE_RECORDING"
if docker compose version >/dev/null 2>&1; then
  services_of() { SITE_ADDRESS=localhost POSTGRES_PASSWORD=x LIVEKIT_API_KEY=x LIVEKIT_API_SECRET=x docker compose -f "$src/compose.yml" --profile "$1" config --services 2>/dev/null | sort | tr '\n' ' '; }
  has() { [[ " $1 " == *" $2 "* ]]; }
  s=$(services_of ai); has "$s" worker && has "$s" ollama && has "$s" whisper && ! has "$s" egress || fail "profile ai runs: $s"
  s=$(services_of ai-remote); has "$s" worker && ! has "$s" ollama && ! has "$s" whisper && ! has "$s" egress || fail "profile ai-remote runs: $s"
  s=$(services_of records); has "$s" worker && has "$s" ollama && has "$s" whisper && has "$s" egress || fail "profile records runs: $s"
fi
echo "setup.sh: all checks passed"
