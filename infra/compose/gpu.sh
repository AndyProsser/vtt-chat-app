#!/usr/bin/env bash
# Sets up a VTT Chat server that has its own NVIDIA GPU: Whisper and Ollama on the card, with the models that suit it.
# A GPU on another machine does the same with remote-ai/setup.sh: the same tiers, keys, image and models.
#
#   ./gpu.sh                   look at the GPU, update .env, print what to run
#   ./gpu.sh --dry-run         the same, but write nothing
#   ./gpu.sh --pull            also pull the recommended language model into the ollama container
#   ./gpu.sh --check           check the GPU, the toolkit and the running services; changes nothing
#
# It changes only a marked block in .env (and adds compose.gpu.yml to COMPOSE_FILE); the old .env is kept as .env.bak.
# Run it again after a new card, or to take a newer recommendation. Which model suits which card, and how sure we are,
# is in gpu-profile.sh and docs/guides/GPU-BOX.md.
set -euo pipefail
export LC_ALL=C
here=$(cd "$(dirname "$0")" && pwd)
cd "$here"
# shellcheck source-path=SCRIPTDIR source=gpu-profile.sh
. "$here/gpu-profile.sh"

mode=setup dry=0 pull=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) dry=1 ;;
    --pull) pull=1 ;;
    --check) mode=check ;;
    -h | --help) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option: $arg (try --help)" >&2; exit 2 ;;
  esac
done

BEGIN="# >>> gpu.sh: the models for this card (replaced each time gpu.sh runs)"
END="# <<< gpu.sh"
detect_gpu
env_val() { if [ -f .env ]; then sed -n "s/^$1=//p" .env | tail -1; fi; }

# ---- --check ----------------------------------------------------------------------------------------------------------

if [ "$mode" = check ]; then
  fails=0
  check_gpu_host
  if [ -f .env ]; then
    case ":$(env_val COMPOSE_FILE):" in
      *:compose.gpu.yml:*) ok "compose.gpu.yml is in COMPOSE_FILE" ;;
      *) bad "compose.gpu.yml is not in COMPOSE_FILE: run ./gpu.sh" ;;
    esac
    running=$(docker compose ps --status running --services 2>/dev/null || true)
    for svc in whisper ollama; do
      if grep -qx "$svc" <<<"$running"; then ok "$svc is running"; else bad "$svc is not running (docker compose up -d)"; fi
    done
    model=$(env_val OLLAMA_MODEL)
    if [ -n "$model" ] && grep -qx ollama <<<"$running"; then
      if docker compose exec -T ollama ollama list 2>/dev/null | awk 'NR>1{print $1}' | grep -qx "$model"; then
        ok "model $model is pulled"
      else
        bad "model $model is not pulled: ./gpu.sh --pull (the worker also fetches it on its first job)"
      fi
    fi
  else
    bad "no .env yet: run ./setup.sh first"
  fi
  say ""
  say "vtt-admin test ai --local tests the local Whisper and Ollama, whatever else is configured."
  if [ "$fails" -eq 0 ]; then say "All checks passed."; exit 0; fi
  say "$fails check(s) failed."
  exit 1
fi

# ---- setup ------------------------------------------------------------------------------------------------------------

if [ -z "$gpu_mb" ]; then
  echo "No NVIDIA GPU answered. Install the NVIDIA driver first (nvidia-smi must work), then run this again." >&2
  echo "(Machines without nvidia-smi can set VTT_GPU_MB and VTT_GPU_CC; see gpu-profile.sh.)" >&2
  exit 1
fi
if [ ! -f .env ] && [ "$dry" -eq 0 ]; then
  echo "No .env here yet: run ./setup.sh (the installer) first, then this." >&2
  exit 1
fi

recommend "$gpu_mb"
image=$(published_image || true)
print_recommendation

# The keys this script owns. Any of them set by hand elsewhere in .env would fight the block, so they are commented out.
KEYS='CUDA_ARCHS|WHISPER_GPU_IMAGE|WHISPER_MODEL_FILE|OLLAMA_MODEL|OLLAMA_FALLBACK_MODELS|OLLAMA_CONTEXT_LENGTH|OLLAMA_FLASH_ATTENTION|OLLAMA_KV_CACHE_TYPE'

new_env() {
  local files
  files=$(env_val COMPOSE_FILE)
  case ":$files:" in *:compose.gpu.yml:*) ;; *) files="${files:-compose.yml}:compose.gpu.yml" ;; esac
  # Everything outside the old block, with the keys we own and the old COMPOSE_FILE line out of the way.
  awk -v b="$BEGIN" -v e="$END" -v keys="^(${KEYS})=" '
    $0 == b { skip = 1; next }
    $0 == e { skip = 0; next }
    skip { next }
    $0 ~ keys { print "# (replaced by gpu.sh) " $0; next }
    /^COMPOSE_FILE=/ { next }
    { print }
  ' .env
  printf 'COMPOSE_FILE=%s\n' "$files"
  printf '%s\n' "$BEGIN"
  gpu_env_lines "$image"
  printf '%s\n' "$END"
}

if [ "$dry" -eq 1 ]; then
  say ""; say "--dry-run: the block gpu.sh would put in .env:"; say "----"
  printf '%s\n' "$BEGIN"; gpu_env_lines "$image"; printf '%s\n' "$END"; say "----"
else
  cp -f .env .env.bak
  tmp=$(mktemp ./.env.XXXXXX)
  new_env > "$tmp"
  chmod 600 "$tmp"
  mv -f "$tmp" .env
  say ""; say "Updated .env (the old one is kept as .env.bak)."
fi

say ""
say "Next:"
if [ -n "$image" ]; then
  say "  docker compose pull && docker compose up -d                 # Whisper from the published image, Ollama on the card"
else
  say "  docker compose up -d --build                                # the first build of Whisper takes about 30 minutes (the image is not published yet)"
fi
say "  ./gpu.sh --pull                                             # fetch $llm now (the worker would fetch it on its first job)"
say "  ./gpu.sh --check                                            # is everything running?"
say "  vtt-admin settings set ai.llm.context $ctx                  # tell the app the window Ollama now serves"
say "  vtt-admin test ai --local"

if [ "$pull" -eq 1 ] && [ "$dry" -eq 0 ]; then
  say ""
  if docker compose ps --status running --services 2>/dev/null | grep -qx ollama; then
    say "Pulling $llm in the ollama container..."
    docker compose exec ollama ollama pull "$llm"
  else
    warn "The ollama container is not running: docker compose up -d first, then ./gpu.sh --pull."
    exit 1
  fi
fi
