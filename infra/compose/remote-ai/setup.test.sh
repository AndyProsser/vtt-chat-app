#!/usr/bin/env bash
# Tests remote-ai/setup.sh with faked GPUs, in a scratch copy (never touches a real .env):  ./setup.test.sh
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }

mkdir -p "$tmp/remote-ai"
cp "$here/setup.sh" "$tmp/remote-ai/"
cp "$here/../gpu-profile.sh" "$tmp/"
# A stand-in docker that finds no image, so the build path is shown and the test needs no network. (The real docker on
# PATH would ask GitHub, and the answer changed once the image was published.) The `has-image` one is the other answer, for the pull path.
mkdir -p "$tmp/no-image" "$tmp/has-image"
printf '#!/bin/sh\nexit 1\n' > "$tmp/no-image/docker"
printf '#!/bin/sh\nexit 0\n' > "$tmp/has-image/docker"
chmod +x "$tmp/no-image/docker" "$tmp/has-image/docker"
# NAME=value arguments become the environment, --options go to the script.
run() {
  local envs=() args=() a
  for a in "$@"; do if [[ $a == --* ]]; then args+=("$a"); else envs+=("$a"); fi; done
  (cd "$tmp/remote-ai" && env VTT_LAN_IP=192.168.1.50 PATH="$tmp/no-image:/usr/bin:/bin" "${envs[@]}" ./setup.sh "${args[@]}" 2>&1)
}
val() { sed -n "s/^$1=//p" "$tmp/remote-ai/.env"; }
clean() { rm -f "$tmp/remote-ai/.env" "$tmp/remote-ai/.env.bak"; }

# one row per card: memory, compute capability, expected model, window, cache
check() {
  local mb=$1 cc=$2 model=$3 ctx=$4 kv=$5
  clean
  run VTT_GPU_NAME=Fake VTT_GPU_MB="$mb" VTT_GPU_CC="$cc" >/dev/null
  [[ $(val OLLAMA_MODEL) == "$model" ]] || fail "$mb MiB: model, got $(val OLLAMA_MODEL)"
  [[ $(val OLLAMA_CONTEXT_LENGTH) == "$ctx" ]] || fail "$mb MiB: window, got $(val OLLAMA_CONTEXT_LENGTH)"
  [[ $(val OLLAMA_KV_CACHE_TYPE) == "$kv" ]] || fail "$mb MiB: cache, got $(val OLLAMA_KV_CACHE_TYPE)"
}
check 4096 6.1 qwen3.5:4b 8192 f16
check 6144 7.5 qwen3.5:4b 8192 f16
check 8192 6.1 qwen3:8b 8192 q8_0
check 12288 8.6 qwen3.5:9b 16384 q8_0
check 16384 8.9 qwen3:14b 16384 q8_0
check 24576 8.9 qwen3:14b 32768 q8_0

# what is written
clean; run VTT_GPU_NAME="GTX 1080" VTT_GPU_MB=8192 VTT_GPU_CC=6.1 >/dev/null
[[ $(val AI_BIND) == 192.168.1.50 ]] || fail "AI_BIND, got $(val AI_BIND)"
[[ $(val CUDA_ARCHS) == 61 ]] || fail "CUDA_ARCHS, got $(val CUDA_ARCHS)"
[[ $(val WHISPER_MODEL_FILE) == ggml-large-v3-turbo-q5_0.bin ]] || fail "whisper model"
[[ $(val OLLAMA_FLASH_ATTENTION) == 1 ]] || fail "flash attention goes with the 8-bit cache"
[[ $(stat -c %a "$tmp/remote-ai/.env") == 600 ]] || fail ".env is private"

# the output tells the operator what to run, and the server commands match the .env
out=$(run VTT_GPU_NAME="GTX 1080" VTT_GPU_MB=8192 VTT_GPU_CC=6.1 --dry-run)
grep -q "vtt-admin settings set ai.llm.model qwen3:8b" <<<"$out" || fail "server model command"
grep -q "ai.llm.context 8192" <<<"$out" || fail "server window command"
grep -q "docker compose up -d --build" <<<"$out" || fail "build path when the image is not published"
grep -q "Measured on a GTX 1080" <<<"$out" || fail "the measured tier says so"
out=$(run PATH="$tmp/has-image:/usr/bin:/bin" VTT_GPU_NAME="GTX 1080" VTT_GPU_MB=8192 VTT_GPU_CC=6.1 --dry-run)
grep -q "docker compose pull && docker compose up -d" <<<"$out" || fail "pull path when the image is published"
! grep -q "up -d --build" <<<"$out" || fail "no build when the image is published"
out=$(run VTT_GPU_NAME=Fake VTT_GPU_MB=12288 VTT_GPU_CC=8.6 --dry-run)
grep -q "Estimate" <<<"$out" || fail "an unmeasured tier says it is an estimate"

# an existing .env is never replaced without --force, and --force keeps the old one
clean; echo "AI_BIND=10.9.9.9" > "$tmp/remote-ai/.env"
out=$(run VTT_GPU_NAME=Fake VTT_GPU_MB=8192 VTT_GPU_CC=6.1)
[[ $(val AI_BIND) == 10.9.9.9 ]] || fail "an existing .env was replaced"
grep -q "left it alone" <<<"$out" || fail "says it left .env alone"
run VTT_GPU_NAME=Fake VTT_GPU_MB=8192 VTT_GPU_CC=6.1 --force >/dev/null
[[ $(val AI_BIND) == 192.168.1.50 ]] || fail "--force did not write"
grep -q "AI_BIND=10.9.9.9" "$tmp/remote-ai/.env.bak" || fail "--force did not keep the old .env"

# --dry-run writes nothing
clean; run VTT_GPU_NAME=Fake VTT_GPU_MB=8192 VTT_GPU_CC=6.1 --dry-run >/dev/null
[[ ! -e "$tmp/remote-ai/.env" ]] || fail "--dry-run wrote a .env"

# a Blackwell card is warned about; no GPU is an error with a hint
out=$(run VTT_GPU_NAME="RTX 5090" VTT_GPU_MB=32768 VTT_GPU_CC=12.0 --dry-run)
grep -q "newer than the CUDA" <<<"$out" || fail "Blackwell warning"
if (cd "$tmp/remote-ai" && env VTT_GPU_NONE=1 PATH=/usr/bin:/bin ./setup.sh >/dev/null 2>"$tmp/err"); then fail "no GPU should fail"; fi
grep -q "nvidia-smi" "$tmp/err" || fail "no-GPU hint"

# --check fails clearly on a machine with nothing set up, and passes nothing it cannot see
clean
if out=$(cd "$tmp/remote-ai" && env VTT_GPU_NONE=1 PATH=/usr/bin:/bin ./setup.sh --check 2>&1); then fail "--check on an empty machine should fail"; fi
grep -q "no NVIDIA GPU answered" <<<"$out" || fail "--check names the missing GPU"
grep -q "no .env yet" <<<"$out" || fail "--check names the missing .env"
echo "remote-ai setup.sh: all checks passed"
