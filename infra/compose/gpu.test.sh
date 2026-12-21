#!/usr/bin/env bash
# Tests gpu.sh with faked GPUs, in a scratch copy (never touches a real .env):  ./gpu.test.sh
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }

cp "$here/gpu.sh" "$here/gpu-profile.sh" "$tmp/"
# A stand-in docker that finds no image (the real one would ask GitHub, and the answer changed once the image was
# published). NAME=value arguments become the environment, --options go to the script.
mkdir -p "$tmp/no-image"
printf '#!/bin/sh\nexit 1\n' > "$tmp/no-image/docker"
chmod +x "$tmp/no-image/docker"
run() {
  local envs=() args=() a
  for a in "$@"; do if [[ $a == --* ]]; then args+=("$a"); else envs+=("$a"); fi; done
  (cd "$tmp" && env PATH="$tmp/no-image:/usr/bin:/bin" "${envs[@]}" ./gpu.sh "${args[@]}" 2>&1)
}
val() { sed -n "s/^$1=//p" "$tmp/.env" | tail -1; }
fresh() { printf 'VTT_VERSION=0.9\nDOMAIN=example.test\nCOMPOSE_PROFILES=records\n' > "$tmp/.env"; rm -f "$tmp/.env.bak"; }
GPU=(VTT_GPU_NAME="GTX 1080" VTT_GPU_MB=8192 VTT_GPU_CC=6.1)

# the .env is what the installer wrote, plus the block, and COMPOSE_FILE names the GPU override
fresh; run "${GPU[@]}" >/dev/null
[[ $(val DOMAIN) == example.test ]] || fail "the rest of .env is kept"
[[ $(val COMPOSE_FILE) == compose.yml:compose.gpu.yml ]] || fail "COMPOSE_FILE, got $(val COMPOSE_FILE)"
[[ $(val OLLAMA_MODEL) == qwen3:8b ]] || fail "model, got $(val OLLAMA_MODEL)"
[[ $(val OLLAMA_CONTEXT_LENGTH) == 8192 ]] || fail "window"
[[ $(val OLLAMA_KV_CACHE_TYPE) == q8_0 ]] || fail "cache"
[[ $(val CUDA_ARCHS) == 61 ]] || fail "CUDA_ARCHS"
[[ $(stat -c %a "$tmp/.env") == 600 ]] || fail ".env is private"
if ! grep -q "^VTT_VERSION=0.9" "$tmp/.env.bak" || grep -q OLLAMA_MODEL "$tmp/.env.bak"; then fail "the old .env is kept untouched"; fi

# running it again replaces the block, it does not stack another
run "${GPU[@]}" >/dev/null
[[ $(grep -c '^OLLAMA_MODEL=' "$tmp/.env") == 1 ]] || fail "the block was stacked"
[[ $(grep -c '^COMPOSE_FILE=' "$tmp/.env") == 1 ]] || fail "COMPOSE_FILE was repeated"
# a bigger card changes it
run VTT_GPU_NAME=Fake VTT_GPU_MB=12288 VTT_GPU_CC=8.6 >/dev/null
[[ $(val OLLAMA_MODEL) == qwen3.5:9b && $(val OLLAMA_CONTEXT_LENGTH) == 16384 ]] || fail "a 12 GB card"
[[ $(grep -c '^OLLAMA_MODEL=' "$tmp/.env") == 1 ]] || fail "the block was stacked after a change"

# a key set by hand elsewhere is commented out, not left to fight the block; other compose files are kept
fresh; printf 'OLLAMA_MODEL=llama3.2:3b\nCOMPOSE_FILE=compose.yml:compose.compat.yml\n' >> "$tmp/.env"
run "${GPU[@]}" >/dev/null
[[ $(val OLLAMA_MODEL) == qwen3:8b ]] || fail "the hand-set model won over the block"
grep -q "^# (replaced by gpu.sh) OLLAMA_MODEL=llama3.2:3b" "$tmp/.env" || fail "the hand-set key is not commented out"
[[ $(val COMPOSE_FILE) == compose.yml:compose.compat.yml:compose.gpu.yml ]] || fail "other compose files kept, got $(val COMPOSE_FILE)"

# --dry-run writes nothing; the small card is told it is tight; an unmeasured tier says it is an estimate
fresh; before=$(md5sum < "$tmp/.env")
out=$(run "${GPU[@]}" --dry-run); [[ $(md5sum < "$tmp/.env") == "$before" ]] || fail "--dry-run wrote"
grep -q "Measured on a GTX 1080" <<<"$out" || fail "the measured tier says so"
out=$(run VTT_GPU_NAME=Fake VTT_GPU_MB=4096 VTT_GPU_CC=6.1 --dry-run); grep -q "Tight" <<<"$out" || fail "small card"
out=$(run VTT_GPU_NAME=Fake VTT_GPU_MB=16384 VTT_GPU_CC=8.9 --dry-run); grep -q "Estimate" <<<"$out" || fail "estimate"

# without an installer-written .env it says what to do first; with no GPU it says so
rm -f "$tmp/.env"
if out=$(run "${GPU[@]}"); then fail "no .env should stop"; fi; grep -q "run ./setup.sh" <<<"$out" || fail "no .env hint"
fresh
if out=$(run VTT_GPU_NONE=1); then fail "no GPU should fail"; fi; grep -q "nvidia-smi" <<<"$out" || fail "no-GPU hint"

# --check
if out=$(run VTT_GPU_NONE=1 --check); then fail "--check on a machine with no GPU should fail"; fi
grep -q "no NVIDIA GPU answered" <<<"$out" || fail "--check names the missing GPU"
grep -q "compose.gpu.yml is not in COMPOSE_FILE" <<<"$out" || fail "--check names the missing override"
echo "gpu.sh: all checks passed"
