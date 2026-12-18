#!/usr/bin/env bash
# Shared by gpu.sh (this server has the GPU) and remote-ai/setup.sh (another machine has it): one place that looks at the
# card and says which models, window and cache suit it, so a local GPU server and a remote GPU box are set up the same way
# and end up with the same .env keys, the same Whisper image and the same models. Source it; it does nothing by itself.
#
# The model is chosen from the card's memory. Only the 8 GB row was measured (a GTX 1080, docs/guides/AI-TUNING.md); the
# others are sizing arithmetic (the model's weights plus its cache at that window, with room kept for the desktop), so run a
# recording you know well through a new tier before trusting it. Whisper is the same on every card: it needs about 1 GB, and
# it never runs at the same time as the language model (it waits for the card).
#
# For a machine where nvidia-smi is out of reach, and for tests, these override what it finds:
#   VTT_GPU_NAME  VTT_GPU_MB (memory in MiB)  VTT_GPU_CC (compute capability, e.g. 6.1)  VTT_LAN_IP
#   VTT_GPU_NONE=1   pretend there is no NVIDIA GPU (for tests on a machine that has one)
#   VTT_CUDA_IMAGE_REPO / VTT_CUDA_IMAGE_TAG   where the prebuilt Whisper image lives

GPU_IMAGE_REPO=${VTT_CUDA_IMAGE_REPO:-ghcr.io/andyprosser/vtt-chat-whisper-cuda}

say() { printf '%s\n' "$*"; }
warn() { printf 'WARN  %s\n' "$*" >&2; }

# Sets gpu_name, gpu_mb, gpu_cc (empty when there is no NVIDIA GPU). With several cards the biggest wins: the containers
# use them all, but the language model has to fit in one.
detect_gpu() {
  gpu_name="" gpu_mb="" gpu_cc=""
  if [ "${VTT_GPU_NONE:-}" = 1 ]; then
    :
  elif [ -n "${VTT_GPU_MB:-}" ]; then
    gpu_name=${VTT_GPU_NAME:-unknown GPU} gpu_mb=$VTT_GPU_MB gpu_cc=${VTT_GPU_CC:-}
  elif command -v nvidia-smi >/dev/null 2>&1; then
    local best
    best=$(nvidia-smi --query-gpu=memory.total,name,compute_cap --format=csv,noheader,nounits 2>/dev/null | sort -t, -k1 -nr | head -1 || true)
    if [ -n "$best" ]; then
      gpu_mb=$(printf '%s' "$best" | cut -d, -f1 | tr -d ' ')
      gpu_name=$(printf '%s' "$best" | cut -d, -f2 | sed 's/^ *//')
      gpu_cc=$(printf '%s' "$best" | cut -d, -f3 | tr -d ' ')
    fi
  fi
  case "$gpu_mb" in *[!0-9]*) gpu_mb="" ;; esac
  return 0
}

lan_ip() {
  if [ -n "${VTT_LAN_IP:-}" ]; then printf '%s' "$VTT_LAN_IP"; return; fi
  ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -1 || true
}

# Sets tier, llm, llm_gb, ctx, kv, fallback, note from the card's total memory in MiB. A desktop and browser hold about
# 1.5 GB of it (the 8 GB card had 6.4 GB free).
recommend() {
  local mb=$1
  fallback="llama3.1:8b" kv=f16
  if [ "$mb" -lt 5500 ]; then
    tier="under 6 GB" llm=qwen3.5:4b llm_gb=3.3 ctx=8192 fallback=""
    note="Tight: the small model invents more on a long session. A card this small is better used for Whisper alone, with the summary on the server's own CPU or another remote."
  elif [ "$mb" -lt 7500 ]; then
    tier="6 GB" llm=qwen3.5:4b llm_gb=3.3 ctx=8192 fallback=""
    note="Estimate. The 8-billion-parameter models do not leave room for a window on this card once the desktop has its share."
  elif [ "$mb" -lt 11000 ]; then
    tier="8 to 10 GB" llm=qwen3:8b llm_gb=5.2 ctx=8192 kv=q8_0
    note="Measured on a GTX 1080 (8 GB). A 16k window needs the 8-bit cache and a model with a small cache (qwen3.5:9b)."
  elif [ "$mb" -lt 15000 ]; then
    tier="12 GB" llm=qwen3.5:9b llm_gb=6.6 ctx=16384 kv=q8_0 fallback="qwen3:8b"
    note="Estimate: the 9-billion model at a 16k window with the 8-bit cache."
  elif [ "$mb" -lt 22000 ]; then
    tier="16 GB" llm=qwen3:14b llm_gb=9.3 ctx=16384 kv=q8_0 fallback="qwen3.5:9b"
    note="Estimate, and a size we have not run on this app's prompts: compare its tales with qwen3.5:9b before relying on it."
  else
    tier="24 GB or more" llm=qwen3:14b llm_gb=9.3 ctx=32768 kv=q8_0 fallback="qwen3.5:9b"
    note="Estimate, and a size we have not run on this app's prompts. The extra memory buys a longer window, not a bigger model."
  fi
}

# CUDA architecture from the compute capability ("6.1" -> 61).
arch_of() { printf '%s' "${1:-}" | tr -d '.'; }

# Prints the published Whisper CUDA image when it exists. Never fatal: with no network, or before the first release that
# publishes it, the answer is simply "no" and the machine builds its own.
published_image() {
  local tag=${VTT_CUDA_IMAGE_TAG:-latest}
  command -v docker >/dev/null 2>&1 || return 1
  timeout 20 docker manifest inspect "$GPU_IMAGE_REPO:$tag" >/dev/null 2>&1 && printf '%s:%s' "$GPU_IMAGE_REPO" "$tag"
}

# The keys both setups share, as .env lines. $1 is the published image, or empty.
gpu_env_lines() {
  local image=$1 arch
  arch=$(arch_of "$gpu_cc")
  cat <<ENVEOF
# CUDA architecture(s) to compile Whisper for when building here ($gpu_name is ${arch:-unknown}). The published image covers 61, 75, 86 and 89.
CUDA_ARCHS=${arch:-61;75;86;89}
${image:+WHISPER_GPU_IMAGE=$image
}WHISPER_MODEL_FILE=ggml-large-v3-turbo-q5_0.bin
# The language model, the window and the cache that fit this card. After changing the window, tell the app too:
# vtt-admin settings set ai.llm.context <the same number>
OLLAMA_MODEL=$llm
${fallback:+OLLAMA_FALLBACK_MODELS=$fallback
}OLLAMA_CONTEXT_LENGTH=$ctx
OLLAMA_FLASH_ATTENTION=$([ "$kv" = f16 ] && echo 0 || echo 1)
OLLAMA_KV_CACHE_TYPE=$kv
ENVEOF
}

print_recommendation() {
  say "GPU          $gpu_name, $gpu_mb MiB (compute capability ${gpu_cc:-unknown})"
  say "Tier         $tier"
  say "Whisper      ggml-large-v3-turbo-q5_0 (about 1 GB of the card, only while it is working)"
  say "Language     $llm (about $llm_gb GB), window $ctx tokens, cache $kv${fallback:+; fallback $fallback}"
  say "Note         $note"
  local arch
  arch=$(arch_of "$gpu_cc")
  if [ -n "$arch" ] && [ "$arch" -ge 100 ] 2>/dev/null; then
    warn "This card (compute capability $gpu_cc) is newer than the CUDA 12.4 the Whisper image is built on. Whisper may not start on it: build with a newer CUDA (CUDA_VERSION in whisper-cuda.Dockerfile)."
  fi
}

# Checks shared by both setups; they count failures in $fails.
check_gpu_host() {
  ok() { printf 'ok    %s\n' "$*"; }
  bad() { printf 'FAIL  %s\n' "$*"; fails=$((fails + 1)); }
  if [ -n "$gpu_mb" ]; then ok "GPU: $gpu_name, $gpu_mb MiB"; else bad "no NVIDIA GPU answered (is the driver installed? try nvidia-smi)"; fi
  if command -v docker >/dev/null 2>&1; then ok "docker is installed"; else bad "docker is not installed"; fi
  if [ "${VTT_GPU_NONE:-}" != 1 ] && command -v nvidia-ctk >/dev/null 2>&1 && nvidia-ctk cdi list 2>/dev/null | grep -q 'nvidia.com/gpu=all'; then
    ok "the NVIDIA Container Toolkit has a CDI entry for the GPU"
  else
    bad "no CDI entry: install the NVIDIA Container Toolkit, then sudo nvidia-ctk cdi generate --output=/etc/cdi/nvidia.yaml"
  fi
}
