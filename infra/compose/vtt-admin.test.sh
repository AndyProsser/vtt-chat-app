#!/usr/bin/env bash
# Tests vtt-admin's machine commands that need no docker, in a scratch copy:  ./vtt-admin.test.sh
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }

cp "$here/vtt-admin" "$tmp/"
# Made-up values, never real ones.
cat > "$tmp/.env" <<'ENV'
SITE_ADDRESS=play.example.com
VTT_VERSION=0.8
POSTGRES_PASSWORD=pw-should-hide
LIVEKIT_API_SECRET=secret-should-hide
LIVEKIT_API_KEY=key-should-hide
CLOUDFLARE_API_TOKEN=token-should-hide
CLOUDFLARE_TUNNEL_TOKEN=tunnel-should-hide
SMTP_CREDENTIALS=creds-should-hide
DATABASE_URL=postgres://vtt:url-pw-should-hide@postgres:5432/vtt
R2_SECRET_KEY=digit-should-hide
export S3_ACCESS_KEY=export-should-hide
  OIDC_CLIENT_SECRET=indent-should-hide
smtp_password=lower-should-hide
OAUTH_PRIVATE_PEM=private-should-hide
ENV

shown=$("$tmp/vtt-admin" config show)
# config show hides every secret, whatever it is called (0.8.3: a Cloudflare token was shown in full)
if grep -q 'should-hide' <<<"$shown"; then fail "a secret was shown: $(grep -o '^[A-Z_]*=[^ ]*should-hide' <<<"$shown" | cut -d= -f1 | tr '\n' ' ')"; fi
grep -qx 'CLOUDFLARE_API_TOKEN=(hidden)' <<<"$shown" || fail "the token's name should still be listed"
# and shows everything else as written
grep -qx 'SITE_ADDRESS=play.example.com' <<<"$shown" || fail "SITE_ADDRESS should be shown"
grep -qx 'VTT_VERSION=0.8' <<<"$shown" || fail "VTT_VERSION should be shown"
echo "vtt-admin.test.sh: ok"
