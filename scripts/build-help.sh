#!/usr/bin/env bash
# Builds the help files the server serves at /help (0.7.2): the three guides and the pictures they show.
#
#   scripts/build-help.sh [OUT_DIR]      (default: help/dist)
#
# The folders are kept as they are in docs/ (guides/ and images/), so a guide's relative picture link
# (`../images/screens/x.png`) works the same from the repository and from the server, with nothing rewritten.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
out="${1:-$root/help/dist}"

rm -rf "$out"
mkdir -p "$out/guides" "$out/images"
for guide in PLAYER-GUIDE DM-GUIDE OPERATOR-GUIDE; do
  cp "$root/docs/guides/$guide.md" "$out/guides/$guide.md"
done
cp -r "$root/docs/images/screens" "$out/images/screens"
echo "help files written to $out"
