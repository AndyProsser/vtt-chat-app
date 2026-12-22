#!/usr/bin/env bash
# Sets up the GPU machine that runs Whisper (and, if you want it, Ollama) for a VTT Chat server.
# A server with its own GPU does the same with ../gpu.sh: the same tiers, keys, image and models.
#
#   ./setup.sh                 look at the GPU, write .env, print what to run here and on the server
#   ./setup.sh --dry-run       the same, but write nothing
#   ./setup.sh --force         replace an existing .env (the old one is kept as .env.bak)
#   ./setup.sh --pull          also pull the recommended language model (host Ollama, or the "ollama" container)
#   ./setup.sh --check         check this machine and the running services; changes nothing
#
# Which model suits which card, and how sure we are, is in ../gpu-profile.sh and docs/guides/GPU-BOX.md.
set -euo pipefail
export LC_ALL=C
here=$(cd "$(dirname "$0")" && pwd)
cd "$here"
# shellcheck source-path=SCRIPTDIR source=../gpu-profile.sh
. "$here/../gpu-profile.sh"

mode=setup dry=0 force=0 pull=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) dry=1 ;;
    --force) force=1 ;;
    --pull) pull=1 ;;
    --check) mode=check ;;
    -h | --help) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option: $arg (try --help)" >&2; exit 2 ;;
  esac
done

detect_gpu
env_val() { if [ -f .env ]; then sed -n "s/^$1=//p" .env | tail -1; fi; }

# ---- --check ----------------------------------------------------------------------------------------------------------

if [ "$mode" = check ]; then
  fails=0
  check_gpu_host
  if [ -f .env ]; then
    bind=$(env_val AI_BIND)
    case "$bind" in
      "" | 0.0.0.0) bad "AI_BIND is '${bind:-unset}': set it to this machine's LAN address (neither service has a password)" ;;
      *) ok "AI_BIND is $bind, not every interface" ;;
    esac
    wp=$(env_val WHISPER_PORT); wp=${wp:-8080}
    if [ -n "$bind" ] && curl -fsS -m 5 -o /dev/null "http://$bind:$wp/" 2>/dev/null; then
      ok "Whisper answers on $bind:$wp"
    else
      bad "Whisper does not answer on ${bind:-?}:$wp (docker compose up -d, then docker compose logs whisper)"
    fi
    op=$(env_val OLLAMA_PORT); op=${op:-11434}
    model=$(env_val OLLAMA_MODEL)
    if tags=$(curl -fsS -m 5 "http://127.0.0.1:$op/api/tags" 2>/dev/null) || tags=$(curl -fsS -m 5 "http://$bind:$op/api/tags" 2>/dev/null); then
      ok "Ollama answers on port $op"
      if [ -n "$model" ]; then
        if printf '%s' "$tags" | grep -q "\"$model\""; then ok "model $model is pulled"; else bad "model $model is not pulled: ./setup.sh --pull"; fi
      fi
    else
      warn "Ollama does not answer on port $op (fine if the language model runs somewhere else)"
    fi
  else
    bad "no .env yet: run ./setup.sh"
  fi
  say ""
  say "From the VTT Chat server, vtt-admin test ai --remote checks the same path the worker uses."
  if [ "$fails" -eq 0 ]; then say "All checks passed."; exit 0; fi
  say "$fails check(s) failed."
  exit 1
fi

# ---- setup ------------------------------------------------------------------------------------------------------------

if [ -z "$gpu_mb" ]; then
  echo "No NVIDIA GPU answered. Install the NVIDIA driver first (nvidia-smi must work), then run this again." >&2
  echo "(Machines without nvidia-smi can set VTT_GPU_MB and VTT_GPU_CC; see ../gpu-profile.sh.)" >&2
  exit 1
fi

recommend "$gpu_mb"
ip=$(lan_ip)
image=$(published_image || true)
print_recommendation
if [ -z "$ip" ]; then
  warn "Could not find this machine's LAN address: set AI_BIND in .env by hand."
  ip="192.168.1.10"
fi

env_text() {
  cat <<EOF
# Written by setup.sh for $gpu_name ($gpu_mb MiB). Edit freely; run ./setup.sh --force to start again.
# This machine's LAN address: the only place Whisper and Ollama listen. Not 0.0.0.0.
AI_BIND=$ip
WHISPER_PORT=8080
WHISPER_LANGUAGE=en
OLLAMA_VERSION=0.40.25
OLLAMA_PORT=11434
$(gpu_env_lines "$image")
EOF
}

if [ "$dry" -eq 1 ]; then
  say ""; say "--dry-run: .env would be:"; say "----"; env_text; say "----"
elif [ -f .env ] && [ "$force" -eq 0 ]; then
  say ""
  say "A .env is already here, so I left it alone (./setup.sh --force replaces it and keeps the old one as .env.bak)."
  say "These are the values I would write:"; say "----"; env_text; say "----"
else
  if [ -f .env ]; then cp -f .env .env.bak; say ""; say "The old .env is kept as .env.bak."; fi
  (umask 077; env_text > .env)
  say ""; say "Wrote .env."
fi

say ""
say "Next, on this machine:"
if [ -n "$image" ]; then
  say "  docker compose pull && docker compose up -d                 # Whisper, from the published image"
else
  say "  docker compose up -d --build                                # Whisper; the first build takes about 30 minutes (the image is not published yet)"
fi
say "  docker compose --profile ollama up -d                       # only if Ollama is not already installed here"
say "  ./setup.sh --pull                                           # fetch $llm"
say "  ./setup.sh --check                                          # is everything answering?"
say ""
say "Then on the VTT Chat server:"
say "  vtt-admin settings set ai.transcription.kind remote"
say "  vtt-admin settings set ai.transcription.url  http://$ip:8080"
say "  vtt-admin settings set ai.transcription.model large-v3-turbo"
say "  vtt-admin settings set ai.llm.kind  remote"
say "  vtt-admin settings set ai.llm.url   http://$ip:11434"
say "  vtt-admin settings set ai.llm.model $llm"
say "  vtt-admin settings set ai.llm.context $ctx"
if [ -n "$fallback" ]; then say "  vtt-admin settings set ai.llm.fallback-models $fallback"; fi
say "  vtt-admin test ai --remote"
say ""
say "And let only the server reach those ports, never the whole network. For example, with ufw (SERVER-IP is the server's address):"
say "  sudo ufw allow from SERVER-IP to $ip port 8080,11434 proto tcp"
if [ "$kv" != f16 ]; then
  say ""
  say "If Ollama is installed on this machine rather than run by the compose file, give its service the same cache settings:"
  say "  sudo systemctl edit ollama   # add under [Service]:  Environment=\"OLLAMA_CONTEXT_LENGTH=$ctx\" \"OLLAMA_FLASH_ATTENTION=1\" \"OLLAMA_KV_CACHE_TYPE=$kv\""
fi

if [ "$pull" -eq 1 ] && [ "$dry" -eq 0 ]; then
  say ""
  if command -v ollama >/dev/null 2>&1; then
    say "Pulling $llm with the Ollama installed here..."
    ollama pull "$llm"
  elif docker compose --profile ollama ps --status running --services 2>/dev/null | grep -qx ollama; then
    say "Pulling $llm in the ollama container..."
    docker compose exec ollama ollama pull "$llm"
  else
    warn "No Ollama to pull into: install it here, or start the container first (docker compose --profile ollama up -d), then run ./setup.sh --pull again."
    exit 1
  fi
fi
