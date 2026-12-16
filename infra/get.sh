#!/usr/bin/env bash
# VTT Chat: one-command server install for a blank Ubuntu (or Debian) machine.
#
#   curl -fsSL https://raw.githubusercontent.com/AndyProsser/vtt-chat-app/main/infra/get.sh | sudo bash
#
# It asks a few questions (your domain, your email), then installs Docker if it is missing, downloads this
# release's server bundle to /opt/vtt-chat, writes fresh secrets, starts everything, makes you the first
# Admin, and prints what to do next. Safe to run again: an existing install is updated, never reset.
#
# Everything it asks can be given as a flag instead (for scripts and for pasting one line):
#   --domain vtt.example.com      the name players will use (its DNS must already point at this machine)
#   --email you@example.com       the first Admin's email   --name "Your Name"   (display name)
#   --version 0.4.0               the release to install (default: the newest stable release)
#   --with-records                also run recording, transcription and summaries (about 6 GB of downloads)
#   --records-remote              recording and the worker here, but the AI (Whisper and the LLM) on another machine you point it at;
#                                 chosen automatically when this CPU lacks AVX, which the local AI needs
#   --records-compat              local AI on a CPU without AVX, using a Whisper built for it (works, but about 5x slower than the audio's length on an old
#                                 CPU; for trying things out). Without this flag a CPU without AVX gets --records-remote
#   --ai                          the AI without recording: Lore Import and search by meaning, on this server (about 6 GB of downloads)
#   --ai-remote                   the same, with the AI (Whisper and the LLM) on another machine you point it at
#   --voice-address 203.0.113.7   where voice (UDP) connects: an IP or DNS name. Found automatically; set it when the
#                                 domain goes through Cloudflare's proxy or the machine is behind NAT (alias: --public-ip)
#   --dir /opt/vtt-chat           where to put it
#   --cloudflare-dns              get the certificate through Cloudflare's DNS challenge instead of ports 80/443 (needs a Cloudflare API token with
#                                 Zone:DNS:Edit; read from $CLOUDFLARE_API_TOKEN or asked for, never taken as an option). HTTPS everywhere, even behind a
#                                 tunnel: point the tunnel at https://<this machine>:443 with the origin server name set to your domain
#   --behind-tunnel               the website arrives through a Cloudflare Tunnel (your line blocks 80/443, or you prefer it): Caddy serves plain
#                                 HTTP and asks for no certificate; see the operator guide for the tunnel's hostname and token
#   --http                        plain HTTP, no certificate: for a LAN or a VPN, or a server with no domain name (a bare IP address or a
#                                 DDNS name is fine for --domain). Passwords and sign-ins cross the network unencrypted, so use it only on a
#                                 network you trust; players' browsers also lose features that need HTTPS
#   --port 8443                   serve on this port instead of 443 (with --http: instead of 80). Forward it on your router. A certificate for a
#                                 non-standard port needs --cloudflare-dns (Let's Encrypt only checks 80 and 443); voice ports are unchanged
#   --content clean|default|graphic   how strong the language and violence in the AI's session tales may be (default: asked on a
#                                 fresh install when recording is on; "default" otherwise). Change it later: vtt-admin settings set ai.tale.content <level>
#   --no-admin                    do not create the first Admin now (make one later: vtt-admin user create <email> --name <name> --accept-consent)
#   --yes                         do not ask anything; every value must come from flags
#   --keep-images                 on an update, do not delete the images of older VTT Chat versions (by default the version
#                                 you came from is kept and anything older is removed once the new one is healthy)
#   --skip-docker-install  --skip-firewall  --dry-run
set -euo pipefail

REPO="${VTT_REPO:-AndyProsser/vtt-chat-app}"
ASSUME_YES=0 DRY_RUN=0 SKIP_DOCKER=0 SKIP_FIREWALL=0 KEEP_IMAGES=0 PREV_IMAGE_VERSION="" WITH_RECORDS=""
HTTP_MODE=0 PORT="" CONTENT="" COMPAT=0 CFDNS=0 RECORDS_PROFILE=records TUNNEL=0 NO_ADMIN=0 BEHIND_CLOUDFLARE=0 DOMAIN="" EMAIL="" NAME="" VERSION="" PUBLIC_IP="" DIR="/opt/vtt-chat"

# ---------- small helpers ----------
if [[ -t 1 ]]; then B=$'\e[1m' G=$'\e[32m' Y=$'\e[33m' R=$'\e[31m' N=$'\e[0m'; else B="" G="" Y="" R="" N=""; fi
say() { printf '%s\n' "$*"; }
step() { printf '\n%s==>%s %s%s%s\n' "$G" "$N" "$B" "$*" "$N"; }
warn() { printf '%s!%s %s\n' "$Y" "$N" "$*" >&2; }
die() { printf '%sError:%s %s\n' "$R" "$N" "$*" >&2; exit 1; }
# apt is chatty and may ask questions: answer them, and keep the noise in a log shown only if something fails.
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
LOG=/var/log/vtt-install.log
apt_q() {
  ((DRY_RUN)) && { say "  (dry run) apt-get $*"; return 0; }
  if ! apt-get -o Dpkg::Progress-Fancy=0 -o Dpkg::Use-Pty=0 "$@" >>"$LOG" 2>&1; then
    tail -n 25 "$LOG" >&2
    die "apt-get $* failed; the full output is in $LOG"
  fi
}
run() { if ((DRY_RUN)); then say "  (dry run) $*"; else "$@"; fi; }

# The image version for a release tag: a stable release follows its MAJOR.MINOR line (the newest patch, never a
# new minor); a dev or rc build is pinned exactly, because only its own tag is published.
version_for_images() {
  local v=${1#v}
  if [[ $v == *-* ]]; then echo "$v"; else echo "${v%.*}"; fi
}

# Cloudflare's published ranges (https://www.cloudflare.com/ips/): the addresses its proxy connects from.
CLOUDFLARE_RANGES="173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22 2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32 2a06:98c0::/29 2c0f:f248::/32"

# Cloudflare proxy addresses (the orange cloud). The website may sit behind it; voice (UDP) goes straight to the machine instead.
is_cloudflare_ip() { [[ $1 =~ ^(104\.(1[6-9]|2[0-9]|3[01])\.|172\.(6[4-9]|7[01])\.|188\.114\.(9[6-9]|1[01][0-9])\.|162\.15[89]\.|141\.101\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.|108\.162\.|173\.245\.|131\.0\.7[2-5]\.|103\.2[12]\.) ]]; }

# Which images an update may delete. Reads "repository tag id" lines (docker image ls) and prints what to remove: VTT Chat's
# own images whose tag is neither of the two to keep (the version now running and the one it replaced), and its untagged
# leftovers (a release-line tag such as 0.5 moves on every pull and leaves the old image without a name). Nothing else is
# ever listed: Postgres, LiveKit, Ollama and anything unrelated on the machine are not ours to delete.
old_images() { # old_images KEEP [KEEP_PREVIOUS]  < "repo tag id" lines
  local keep=$1 prev=${2:-} repo tag id
  while read -r repo tag id; do
    [[ $repo =~ /vtt-chat-(backend|worker|caddy|whisper-compat)$ ]] || continue
    if [[ $tag == "<none>" ]]; then echo "$id"; elif [[ $tag != "$keep" && $tag != "$prev" ]]; then echo "$repo:$tag"; fi
  done
}
# Tells browsers to use HTTPS only for this site (HSTS), by a file Caddy imports. Written once, and only after the certificate
# is known to work: a browser that has seen the header refuses plain HTTP and certificate warnings for this hostname for the
# next 30 days, which is right for a real certificate and wrong for anything else. Not for localhost, and not behind a tunnel
# (there the browser talks to Cloudflare, and HSTS is a Cloudflare setting). An existing file is left alone, so an operator
# who empties it keeps it off. Prints nothing; succeeds only when it wrote the file.
enable_hsts() { # <install dir>
  local f=$1/tls.d/hsts.caddy
  [[ -e $f ]] && return 1
  mkdir -p "$1/tls.d"
  cat > "$f" <<'HSTS'
# Browsers that have visited this site use HTTPS only for it for the next 30 days (written by the installer once the
# certificate worked). To turn it off, delete the "header" line but keep this file, then: docker compose restart caddy
# This hostname only: other names under your domain are not affected.
header Strict-Transport-Security "max-age=2592000"
HSTS
}
# A host to serve on. With --http (a LAN or VPN) a bare IPv4 address or a single-label name is fine too.
valid_host() { # valid_host <host> <http-mode 0|1>
  valid_domain "$1" && return 0
  (($2)) || return 1
  [[ $1 =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ || $1 =~ ^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?$ ]]
}
valid_content() { [[ $1 == clean || $1 == default || $1 == graphic ]]; }
valid_port() { [[ $1 =~ ^[0-9]{1,5}$ ]] && (($1 >= 1 && $1 <= 65535)); }
# The address people open: the scheme, the host, and the port only when it is not the scheme's own.
site_origin() { # site_origin <scheme> <host> <port>
  local default=443; [[ $1 == http || $1 == ws ]] && default=80
  if (($3 == default)); then echo "$1://$2"; else echo "$1://$2:$3"; fi
}
# Sets KEY=value in an env file: replaces the line, or adds it.
set_env() { # set_env <file> <key> <value>
  if grep -q "^$2=" "$1" 2>/dev/null; then sed -i "s|^$2=.*|$2=${3//|/\\|}|" "$1"; else printf '%s=%s\n' "$2" "$3" >> "$1"; fi
}
valid_domain() { [[ $1 =~ ^([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$ || $1 == localhost ]]; }
valid_email() { [[ $1 =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]]; }

# Reading answers works even when this script itself is piped from curl: the terminal is /dev/tty.
have_tty() { [[ -r /dev/tty && -w /dev/tty ]] && (: </dev/tty) 2>/dev/null; }
ask() { # ask VAR "question" [default]
  local var=$1 q=$2 def=${3:-} reply
  if ((ASSUME_YES)) || ! have_tty; then die "$q  (give it with a flag, or run without --yes in a terminal)"; fi
  if [[ -n $def ]]; then printf '%s [%s]: ' "$q" "$def" >/dev/tty; else printf '%s: ' "$q" >/dev/tty; fi
  IFS= read -r reply </dev/tty || true
  printf -v "$var" '%s' "${reply:-$def}"
}
confirm() { # confirm "question" default(y|n)
  local q=$1 def=${2:-n} reply
  if ((ASSUME_YES)) || ! have_tty; then [[ $def == y ]]; return; fi
  printf '%s [%s]: ' "$q" "$([[ $def == y ]] && echo Y/n || echo y/N)" >/dev/tty
  IFS= read -r reply </dev/tty || true
  reply=${reply:-$def}
  [[ $reply =~ ^[Yy] ]]
}

# Writes which services this install runs into an env file that does not say yet. An install that already runs a
# shape keeps it: changing that is the operator's decision, never something an update does.
write_profile() { # file profile
  grep -q '^COMPOSE_PROFILES=' "$1" && return 1
  echo "COMPOSE_PROFILES=$2" >> "$1"
  case $2 in ai | ai-remote) printf 'FEATURE_AI=true\nFEATURE_RECORDING=false\n' >> "$1" ;; esac
}
# The same shape with the models on another machine.
remote_profile() { case $1 in ai | ai-remote) echo ai-remote ;; *) echo records-remote ;; esac; }

# Sourcing this file with VTT_GET_SOURCE_ONLY=1 loads the helpers above and runs nothing (for the tests).
if [[ ${VTT_GET_SOURCE_ONLY:-} == 1 ]]; then return 0 2>/dev/null || exit 0; fi

# ---------- arguments ----------
while (($#)); do
  case $1 in
    --domain) DOMAIN=${2:?--domain needs a value}; shift 2 ;;
    --email) EMAIL=${2:?--email needs a value}; shift 2 ;;
    --name) NAME=${2:?--name needs a value}; shift 2 ;;
    --version) VERSION=${2:?--version needs a value}; shift 2 ;;
    --voice-address | --public-ip) PUBLIC_IP=${2:?$1 needs a value}; shift 2 ;;
    --dir) DIR=${2:?--dir needs a value}; shift 2 ;;
    --no-admin) NO_ADMIN=1; shift ;;
    --behind-tunnel) TUNNEL=1; shift ;;
    --cloudflare-dns) CFDNS=1; shift ;;
    --http) HTTP_MODE=1; shift ;;
    --port) PORT=${2:?--port needs a value}; shift 2 ;;
    --content) CONTENT=${2:?--content needs clean, default or graphic}; shift 2 ;;
    --with-records) WITH_RECORDS=1; shift ;;
    --no-records) WITH_RECORDS=0; shift ;;
    --records-compat) WITH_RECORDS=1; COMPAT=1; shift ;;
    --records-remote) WITH_RECORDS=1; RECORDS_PROFILE=records-remote; shift ;;
    --ai) WITH_RECORDS=1; RECORDS_PROFILE=ai; shift ;;
    --ai-remote) WITH_RECORDS=1; RECORDS_PROFILE=ai-remote; shift ;;
    --yes | -y) ASSUME_YES=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    --skip-docker-install) SKIP_DOCKER=1; shift ;;
    --skip-firewall) SKIP_FIREWALL=1; shift ;;
    --keep-images) KEEP_IMAGES=1; shift ;;
    -h | --help) sed -n '2,/^set -euo/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "unknown option: $1 (try --help)" ;;
  esac
done

if [[ -n $CONTENT ]]; then valid_content "$CONTENT" || die "--content must be clean, default or graphic"; fi
if [[ -n $PORT ]]; then valid_port "$PORT" || die "--port must be a number from 1 to 65535"; fi
((HTTP_MODE && TUNNEL)) && die "--http and --behind-tunnel both mean plain HTTP: pick one (a tunnel brings its own HTTPS)"
((HTTP_MODE && CFDNS)) && die "--http has no certificate, so --cloudflare-dns does not apply: drop one of them"

# Root is needed to install Docker, open the firewall and link /usr/local/bin. Without it (a test run, or Docker already
# there and the firewall handled by you) pass both skip flags.
if [[ $EUID -ne 0 ]] && ! ((DRY_RUN)) && ! ((SKIP_DOCKER && SKIP_FIREWALL)); then
  die "run this as root:  curl -fsSL https://raw.githubusercontent.com/$REPO/main/infra/get.sh | sudo bash"
fi

say "${B}VTT Chat server installer${N}"

# ---------- 1. the machine ----------
step "Checking this machine"
OS_ID="" OS_VERSION=""
if [[ -r /etc/os-release ]]; then OS_ID=$(. /etc/os-release && echo "${ID:-}"); OS_VERSION=$(. /etc/os-release && echo "${VERSION_ID:-}"); fi
case $OS_ID in
  ubuntu | debian) say "  $OS_ID $OS_VERSION: supported" ;;
  *) warn "this is ${OS_ID:-an unknown system}; the installer is written for Ubuntu Server (22.04 or newer) and may not work" ;;
esac
[[ $(uname -m) == x86_64 ]] || die "this CPU is $(uname -m); VTT Chat runs on 64-bit Intel or AMD (x86-64) only"
mem_mb=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo 2>/dev/null || echo 0)
disk_gb=$(df -Pk "$(dirname "$DIR")" 2>/dev/null | awk 'NR==2 {print int($4/1048576)}' || echo 0)
say "  memory ${mem_mb} MB, free disk ${disk_gb} GB"
((mem_mb >= 3500)) || warn "less than 4 GB of memory: chat and voice are fine, recording and summaries need more (8 GB or more)"
((disk_gb >= 15)) || warn "less than 15 GB free: recordings and the AI models need room (30 GB or more is comfortable)"

# A minimal Ubuntu install lacks things this script and the guide lean on (curl, tar, openssl, gpg, ss, nano...). Fetch what is missing.
declare -A PKG_FOR=([curl]=curl [tar]=tar [openssl]=openssl [gpg]=gnupg [ss]=iproute2 [hostname]=hostname [getent]=libc-bin [nano]=nano [awk]=gawk [sed]=sed [grep]=grep)
missing_pkgs=(ca-certificates)
for tool in "${!PKG_FOR[@]}"; do command -v "$tool" >/dev/null 2>&1 || missing_pkgs+=("${PKG_FOR[$tool]}"); done
if ((${#missing_pkgs[@]} > 1)) || ! dpkg -s ca-certificates >/dev/null 2>&1; then
  step "Installing small tools this minimal system lacks: ${missing_pkgs[*]}"
  apt_q update
  apt_q install -y "${missing_pkgs[@]}"
fi

# ---------- 2. the questions ----------
step "A few questions"
if [[ -z $DOMAIN ]]; then
  if ((HTTP_MODE)); then
    say "  Players will open this address in a browser: this machine's IP address or any name that reaches it (a DDNS name is fine)."
    ask DOMAIN "The address players will use (for example 192.168.1.20, or myserver.duckdns.org)"
  else
    say "  Players will open this address in a browser. It needs a DNS record pointing at the public IP of this machine"
    say "  (an \"A\" record) before the secure certificate can be issued. A free DDNS name (DuckDNS, No-IP) works too."
    ask DOMAIN "Your domain name (for example vtt.example.com)"
  fi
fi
DOMAIN=$(printf '%s' "$DOMAIN" | tr '[:upper:]' '[:lower:]' | sed 's#^https\?://##; s#/.*$##')
if ! valid_host "$DOMAIN" "$HTTP_MODE"; then
  if ((HTTP_MODE)); then die "\"$DOMAIN\" does not look like a domain name or an IP address"; else die "\"$DOMAIN\" does not look like a domain name (an IP address or a short name needs --http)"; fi
fi

EXISTING=0
[[ -f $DIR/.env ]] && EXISTING=1
# An update with no flags keeps how the site was set up: read it back from the existing configuration.
if ((EXISTING)); then
  prev_origin=$(sed -n 's/^PUBLIC_ORIGIN=//p' "$DIR/.env" | head -1)
  if [[ -n $prev_origin && $HTTP_MODE == 0 && -z $PORT ]]; then
    [[ $prev_origin == http://* ]] && HTTP_MODE=1
    prev_port=${prev_origin##*:}; [[ $prev_port =~ ^[0-9]+$ ]] && PORT=$prev_port
  fi
fi
# Which scheme and port the site is served on (the scheme's own unless --port or an earlier install says otherwise).
if ((HTTP_MODE)); then SCHEME=http WSCHEME=ws DEFAULT_PORT=80; else SCHEME=https WSCHEME=wss DEFAULT_PORT=443; fi
PORT=${PORT:-$DEFAULT_PORT}
CUSTOM_SITE=0; ((HTTP_MODE || PORT != DEFAULT_PORT)) && CUSTOM_SITE=1
SITE_ORIGIN=$(site_origin "$SCHEME" "$DOMAIN" "$PORT")
if ((HTTP_MODE)); then WEB_PORTS="$PORT"; elif ((PORT != 443)); then WEB_PORTS="$PORT"; else WEB_PORTS="80 443"; fi
if ((EXISTING)); then
  say "  An install already exists in $DIR: it will be updated and your data and secrets kept."
else
  ((NO_ADMIN)) || [[ -n $EMAIL ]] || ask EMAIL "Your email address (it becomes the Admin account; nothing is sent to it)"
  ((NO_ADMIN)) || valid_email "$EMAIL" || die "\"$EMAIL\" does not look like an email address"
  if ((NO_ADMIN)); then :; elif [[ -z $NAME ]]; then if ((ASSUME_YES)); then NAME=${EMAIL%%@*}; else ask NAME "Your name, as players will see it" "${EMAIL%%@*}"; fi; fi
  if [[ -z $WITH_RECORDS ]]; then
    say "  The AI sorts a Game Master's old notes into their campaign, searches it, and can write up recorded sessions,"
    say "  all on this server. It downloads about 6 GB of models and wants 8 GB of memory; you can add it later."
    if confirm "Turn on the AI now?" n; then
      WITH_RECORDS=1
      say "  Recording keeps each session's voice, to be transcribed and summarised. Without it the AI works from notes only."
      confirm "Turn on recording as well?" n || RECORDS_PROFILE=ai
    else WITH_RECORDS=0; fi
  fi
  if [[ -z $CONTENT && $WITH_RECORDS == 1 ]] && ! ((ASSUME_YES)) && have_tty; then
    say "  The AI retells each session as a tale. How strong may its language and violence be?"
    say "    clean    no strong language, violence kept off the page (for family or school groups)"
    say "    default  ordinary fantasy adventure"
    say "    graphic  violence and strong language told plainly"
    while :; do
      ask CONTENT "Content level" default
      valid_content "$CONTENT" && break
      warn "type clean, default or graphic"; CONTENT=""
    done
  fi
fi

if [[ $WITH_RECORDS == 1 && $RECORDS_PROFILE != *-remote && $COMPAT == 0 && $(uname -m) == x86_64 ]] && ! grep -qm1 -w avx /proc/cpuinfo 2>/dev/null; then
  warn "this CPU has no AVX, which the local Whisper and LLM need (they would crash). The rest will run here, but the AI must run on another machine:"
  say "    after the install: vtt-admin settings set ai.transcription.kind remote, ai.transcription.url, ai.llm.kind remote, ai.llm.url (operator guide: a gaming PC as the AI), and ai.fallback.enabled false"
  RECORDS_PROFILE=$(remote_profile "$RECORDS_PROFILE")
fi

CF_TOKEN=""
# On an update this switches the site to the DNS challenge too (the token may already be saved from an earlier run).
if ((CFDNS)) && ! grep -qs '^CLOUDFLARE_API_TOKEN=' "$DIR/.env"; then
  CF_TOKEN=${CLOUDFLARE_API_TOKEN:-}
  if [[ -z $CF_TOKEN ]]; then
    have_tty || die "--cloudflare-dns needs a Cloudflare API token: set CLOUDFLARE_API_TOKEN in the environment, or run in a terminal to be asked"
    printf 'Cloudflare API token (Zone:DNS:Edit on %s; typing is hidden): ' "${DOMAIN#*.}" >/dev/tty
    IFS= read -rs CF_TOKEN </dev/tty || true
    printf '\n' >/dev/tty
  fi
  [[ $CF_TOKEN =~ ^[A-Za-z0-9_-]{20,}$ ]] || die "that does not look like a Cloudflare API token"
fi

# ---------- 3. which release ----------
step "Choosing the release"
if [[ -z $VERSION && $EXISTING == 1 && -f $DIR/.installed-version ]]; then
  # An update stays on the installed MAJOR.MINOR line: a new minor changes how server and apps talk, and is a deliberate
  # upgrade (name it with --version), never something a plain re-run does.
  cur=$(tr -d '[:space:]' < "$DIR/.installed-version"); cur=${cur#v}; line=${cur%%-*}; line=${line%.*}
  stable_only=1; [[ $cur == *-* ]] && stable_only=0
  VERSION=$(curl -fsSL "https://api.github.com/repos/$REPO/releases?per_page=50" 2>/dev/null | sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p' \
    | grep -E "^v${line//./\\.}\.[0-9]+(-.*)?$" | { if ((stable_only)); then grep -v -- '-'; else cat; fi; } | head -1 || true)
  [[ -n $VERSION ]] || { VERSION=$cur; say "  no newer release of the $line line found; keeping $cur"; }
fi
if [[ -z $VERSION ]]; then
  VERSION=$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" 2>/dev/null | sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p' | head -1 || true)
  [[ -n $VERSION ]] || die "could not find the newest release on GitHub; name one with --version (for example --version 0.4.0)"
fi
TAG="v${VERSION#v}"
IMAGE_VERSION=$(version_for_images "$TAG")
say "  release $TAG (images: $IMAGE_VERSION)"

# ---------- 4. network ----------
step "Checking the network"
local_ips=$(hostname -I 2>/dev/null || true)
if [[ -z $PUBLIC_IP ]]; then
  detected=$(curl -fsS --max-time 8 https://api.ipify.org 2>/dev/null || true)
  if [[ $detected =~ ^[0-9.]+$ ]]; then
    say "  public address: $detected"
    # If this machine does not carry that address itself, it is behind NAT: LiveKit must be told to advertise it.
    if [[ " $local_ips " != *" $detected "* ]]; then PUBLIC_IP=$detected; say "  (behind NAT: LiveKit will advertise $detected)"; fi
  else
    warn "could not find the public address; if this machine is behind a router, re-run with --public-ip <address>"
  fi
fi
if ((HTTP_MODE)); then
  say "  plain HTTP on port $PORT: no certificate and no DNS check; players open $SITE_ORIGIN"
elif [[ $DOMAIN != localhost ]] && ((TUNNEL == 0 && CFDNS == 0)); then
  resolved=$(getent ahostsv4 "$DOMAIN" 2>/dev/null | awk 'NR==1 {print $1}' || true)
  expected=${PUBLIC_IP:-${detected:-}}
  if [[ -z $resolved ]]; then
    warn "$DOMAIN does not resolve yet. Add a DNS \"A\" record pointing it at ${expected:-the public IP of this machine}; the certificate is issued once it does."
    ((ASSUME_YES)) || confirm "Carry on anyway?" y || die "stopped: set the DNS record and run this again"
  elif is_cloudflare_ip "$resolved"; then
    BEHIND_CLOUDFLARE=1
    say "  $DOMAIN goes through Cloudflare's proxy ($resolved): the website is protected, voice goes straight to this machine."
    if [[ -z $PUBLIC_IP && ${detected:-} =~ ^[0-9.]+$ ]]; then PUBLIC_IP=$detected; fi
    if [[ -n $PUBLIC_IP ]]; then say "  voice will be advertised at $PUBLIC_IP (change later: vtt-admin voice-address <ip|name|auto>)"; else
      warn "could not find this machine's public address; re-run with --voice-address <ip or name>"; fi
    say "    In Cloudflare: SSL/TLS mode \"Full (strict)\"; the voice ports below must reach this machine directly (no proxy, no tunnel)."
  elif [[ -n $expected && $resolved != "$expected" ]]; then
    warn "$DOMAIN points at $resolved but the public address of this machine is $expected. The secure certificate will not be issued until they match."
    ((ASSUME_YES)) || confirm "Carry on anyway?" n || die "stopped: fix the DNS record and run this again"
  else
    say "  $DOMAIN -> $resolved: good"
  fi
fi

if ((DRY_RUN)); then
  step "Dry run: nothing below was done"
  say "  would install Docker (unless present), fetch $TAG to $DIR, run setup.sh for $DOMAIN, start the stack,"
  say "  create the Admin ${EMAIL:-(existing)} and print a sign-in code."
  exit 0
fi

# ---------- 5. Docker ----------
if docker compose version >/dev/null 2>&1; then
  say "  Docker with Compose: present"
elif ((SKIP_DOCKER)); then
  die "Docker with the Compose plugin is not installed (and --skip-docker-install was given)"
else
  step "Installing Docker"
  [[ $OS_ID == ubuntu || $OS_ID == debian ]] || die "automatic Docker install supports Ubuntu and Debian; install Docker and re-run with --skip-docker-install"
  codename=$(. /etc/os-release && echo "${VERSION_CODENAME:-}")
  apt_q update
  apt_q install -y ca-certificates curl gnupg
  if curl -fsSI "https://download.docker.com/linux/$OS_ID/dists/$codename/InRelease" >/dev/null 2>&1; then
    say "  from the official Docker apt repository ($codename)"
    install -m 0755 -d /etc/apt/keyrings
    curl -fsSL "https://download.docker.com/linux/$OS_ID/gpg" -o /etc/apt/keyrings/docker.asc
    chmod a+r /etc/apt/keyrings/docker.asc
    # Docker's own repository, in the current deb822 format, so Docker updates with the rest of the system
    # (sudo apt-get update && sudo apt-get upgrade). Nothing is upgraded behind your back: a Docker restart would drop a live session.
    cat > /etc/apt/sources.list.d/docker.sources <<SRC
Types: deb
URIs: https://download.docker.com/linux/$OS_ID
Suites: $codename
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
SRC
    rm -f /etc/apt/sources.list.d/docker.list
    apt_q update
    apt_q install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
  else
    # A release newer than Docker's repository knows about: the distribution's own packages are current enough.
    say "  Docker's repository has no $codename yet; using the distribution's docker.io and docker-compose-v2"
    apt_q install -y docker.io docker-compose-v2
  fi
  systemctl enable --now docker >/dev/null 2>&1 || true
  docker compose version >/dev/null 2>&1 || die "Docker installed but \"docker compose\" does not work"
fi

# The bundle's health checks poll quickly only while a container starts (start_interval), which keeps an idle server's
# CPU near zero and needs Docker Engine 25 (January 2024) or newer. Say so here, before anything is replaced.
engine=$(docker version --format '{{.Server.Version}}' 2>/dev/null || true)
if [[ ${engine%%.*} =~ ^[0-9]+$ ]] && ((${engine%%.*} < 25)); then
  die "Docker Engine $engine is too old: VTT Chat needs 25 or newer. Update Docker (sudo apt-get update && sudo apt-get install --only-upgrade docker-ce docker.io) and run this again"
fi

# The person running the installer can then use docker (and vtt-admin) without sudo, after their next login.
if [[ -n ${SUDO_USER:-} && $SUDO_USER != root ]] && getent group docker >/dev/null 2>&1; then
  if ! id -nG "$SUDO_USER" 2>/dev/null | tr ' ' '\n' | grep -qx docker; then
    usermod -aG docker "$SUDO_USER" && say "  added $SUDO_USER to the docker group (takes effect at their next login; or run: newgrp docker)"
  fi
fi

# ---------- 5c. firewall ----------
# Install ufw if it is missing, open what VTT Chat needs (SSH first, so enabling it cannot lock you out) and switch it on if it was off. NOTE: ports that Docker publishes (80 and 443 here) bypass ufw by Docker's
# design; ufw protects the host's other services and LiveKit's voice ports.
FW_NOTE=""
if ((SKIP_FIREWALL)); then
  FW_NOTE="skipped (--skip-firewall)"
else

  if ! command -v ufw >/dev/null 2>&1; then
    step "Installing the firewall (ufw)"
    apt_q install -y ufw
  fi
  if command -v ufw >/dev/null 2>&1; then
    # (Ubuntu ships ufw installed but off, so "present" is not "on": it is switched on here unless you pass --skip-firewall.)
    fw_was_active=0; ufw status 2>/dev/null | grep -q "Status: active" && fw_was_active=1
    if true; then
      step "Opening the needed ports in the firewall (ufw)"
      ssh_ports=$(ss -Hltnp 2>/dev/null | awk '/sshd/ {n=split($4,a,":"); print a[n]}' | sort -u | tr '\n' ' ')
      for port in ${ssh_ports:-22}; do ufw allow "$port/tcp" >/dev/null; done
      if ((CUSTOM_SITE)); then
        ufw allow "$PORT/tcp" >/dev/null
        ((HTTP_MODE)) || ufw allow "$PORT/udp" >/dev/null
      else
        ufw allow 80/tcp >/dev/null
        ufw allow 443/tcp >/dev/null
        ufw allow 443/udp >/dev/null
      fi
      ufw allow 7881/tcp >/dev/null
      ufw allow 50000:50200/udp >/dev/null
      # Caddy and the backend reach LiveKit's signalling (7880, host-networked) from Docker's bridge networks.
      ufw allow from 172.16.0.0/12 to any port 7880 proto tcp >/dev/null
      ufw allow from 192.168.0.0/16 to any port 7880 proto tcp >/dev/null
      if ((fw_was_active == 0)); then ufw --force enable >/dev/null && say "  firewall switched on (SSH on ${ssh_ports:-22}, then the ports above)"; fi
      FW_NOTE="opened in ufw on this machine"
    fi
  else
    FW_NOTE="could not install ufw"
  fi
fi

# ---------- 5b. are the ports free? ----------
# Skip only when our own stack is the one running (an update); a half-finished earlier attempt must still be checked.
own_running=0
if ((EXISTING)) && [[ -f $DIR/compose.yml ]] && [[ -n $(cd "$DIR" && docker compose ps -q 2>/dev/null) ]]; then own_running=1; fi
if ((own_running == 0)) && command -v ss >/dev/null 2>&1; then
  busy=""
  for port in $WEB_PORTS 7880 7881; do
    who=$(ss -Hltnp 2>/dev/null | awk -v p=":$port" '$4 ~ p"$" {print $NF}' | sort -u | head -2 | tr '\n' ' ')
    [[ -n $(ss -Hltn 2>/dev/null | awk -v p=":$port" '$4 ~ p"$"') ]] && busy+="    $port/tcp  ${who:-(something is listening)}\n"
  done
  if [[ -n $busy ]]; then
    printf '%s\n' "${R}These ports are already in use on this machine, and VTT Chat needs them:${N}" >&2
    printf '%b' "$busy" >&2
    say "  Another web server, a proxy, or an earlier install is using them. Stop it (find it with: ss -ltnp), then run this again."
    say "  Docker containers using them:  docker ps --format '{{.Names}}  {{.Ports}}' | grep -E ':(${WEB_PORTS// /|}|7880|7881)->'"
    die "ports busy; nothing was changed"
  fi
fi

# ---------- 6. the bundle ----------
step "Downloading the server bundle ($TAG)"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fsSL "https://codeload.github.com/$REPO/tar.gz/refs/tags/$TAG" -o "$tmp/bundle.tar.gz" \
  || die "could not download $TAG (is the version right? releases: https://github.com/$REPO/releases)"
mkdir -p "$tmp/src"
tar -xzf "$tmp/bundle.tar.gz" -C "$tmp/src" --strip-components=1 --wildcards '*/infra/compose/*' '*/tauri-client/Cargo.toml' 2>/dev/null \
  || die "the download for $TAG did not contain the server bundle"
[[ -f $tmp/src/infra/compose/compose.yml ]] || die "the download for $TAG has no infra/compose/compose.yml"

mkdir -p "$DIR"
# The bundle files are replaced; .env, livekit.yaml and the Docker volumes (your data) are never touched.
for f in "$tmp"/src/infra/compose/*; do
  base=$(basename "$f")
  [[ $base == .env || $base == livekit.yaml ]] && continue
  if [[ -d $f ]]; then mkdir -p "$DIR/$base" && cp -a "$f/." "$DIR/$base/"; else cp -rf "$f" "$DIR/$base"; fi
done
chmod +x "$DIR"/*.sh "$DIR/vtt-admin" 2>/dev/null || true
echo "$TAG" > "$DIR/.installed-version"

# ---------- 7. configure, pull, start ----------
cd "$DIR"
if ((EXISTING)); then
  step "Updating the existing install"
  # Keep the operator's settings; only move the image version (and the domain if it changed).
  PREV_IMAGE_VERSION=$(sed -n 's/^VTT_VERSION=//p' .env | head -1)
  sed -i "s|^VTT_VERSION=.*|VTT_VERSION=$IMAGE_VERSION|; s|^SITE_ADDRESS=.*|SITE_ADDRESS=$DOMAIN|" .env
  if [[ $WITH_RECORDS == 1 ]] && write_profile .env "$RECORDS_PROFILE"; then say "  AI: on ($RECORDS_PROFILE)"; fi
  if ((COMPAT)) && ! grep -q '^COMPOSE_FILE=' .env; then echo "COMPOSE_FILE=compose.yml:compose.compat.yml" >> .env; fi
else
  step "Writing the configuration (fresh secrets, never shown)"
  VTT_VERSION="$IMAGE_VERSION" ./setup.sh "$DOMAIN" ${PUBLIC_IP:+"$PUBLIC_IP"}
  if [[ $WITH_RECORDS == 1 ]]; then write_profile .env "$RECORDS_PROFILE"; say "  AI: on ($RECORDS_PROFILE)"; fi
  if ((COMPAT)); then echo "COMPOSE_FILE=compose.yml:compose.compat.yml" >> .env; say "  local AI with the Whisper built for CPUs without AVX (slow)"; fi
fi
if ((CUSTOM_SITE)); then
  # A site on another port, or plain HTTP: Caddy listens on the port in its site address, so that is the port published; the
  # other of Caddy's two ports stays on this machine's loopback, out of the way. The server's own links and the voice
  # address carry the same scheme and port.
  if ((HTTP_MODE)); then
    set_env .env CADDY_SITE "http://$DOMAIN:$PORT"
    set_env .env CADDY_HTTP_PORTS "$PORT:$PORT"
    set_env .env CADDY_HTTPS_PORTS "127.0.0.1:18443:443"
  else
    set_env .env CADDY_SITE "$DOMAIN:$PORT"
    set_env .env CADDY_HTTP_PORTS "127.0.0.1:18080:80"
    set_env .env CADDY_HTTPS_PORTS "$PORT:$PORT"
  fi
  set_env .env PUBLIC_ORIGIN "$SITE_ORIGIN"
  set_env .env LIVEKIT_PUBLIC_URL "$(site_origin "$WSCHEME" "$DOMAIN" "$PORT")/livekit"
  say "  site on $SITE_ORIGIN"
fi
if ((CFDNS)); then
  mkdir -p tls.d
  printf 'tls {\n\tdns cloudflare {env.CLOUDFLARE_API_TOKEN}\n\tresolvers 1.1.1.1 1.0.0.1\n}\n' > tls.d/cloudflare.caddy
  grep -q '^CLOUDFLARE_API_TOKEN=' .env || printf 'CLOUDFLARE_API_TOKEN=%s\n' "$CF_TOKEN" >> .env
  sed -i '/^CADDY_SITE=http:/d' .env   # leave the plain-HTTP tunnel mode: the site has a real certificate now
  chmod 600 .env
  say "  certificate through Cloudflare's DNS challenge (no inbound 80/443 needed)"
fi
if ((TUNNEL)); then
  grep -q '^CADDY_SITE=' .env || echo "CADDY_SITE=http://$DOMAIN" >> .env
  grep -q '^CLIENT_IP_HEADERS=' .env || echo "CLIENT_IP_HEADERS=CF-Connecting-IP" >> .env
  say "  website through a Cloudflare Tunnel: Caddy serves plain HTTP on port 80"
elif ((BEHIND_CLOUDFLARE)); then
  # Caddy then sees Cloudflare's addresses, not the visitors': trust Cloudflare to say who they are.
  grep -q '^TRUSTED_PROXIES=' .env || {
    echo "TRUSTED_PROXIES=private_ranges $CLOUDFLARE_RANGES"
    echo "CLIENT_IP_HEADERS=CF-Connecting-IP"
  } >> .env
fi

# .env holds the secrets: readable by root and the docker group (who can read everything through docker anyway), so vtt-admin works for them.
if getent group docker >/dev/null 2>&1 && [[ -f .env ]]; then chgrp docker .env && chmod 640 .env; fi

step "Downloading the server images"
docker compose pull

# 0.7.0 moved the database to Postgres 18, which needs the data dumped and restored into a new volume. This does nothing
# on a fresh install or an instance already on 18; on an older one it must run BEFORE the stack starts, or the new
# Postgres would start on an empty volume. The old volume is kept. See docs/guides/OPERATOR-GUIDE.md.
if [[ -x ./upgrade-postgres-18.sh ]]; then
  ./upgrade-postgres-18.sh --if-needed --no-start || die "the database upgrade to Postgres 18 stopped; your data is untouched (see above). Fix it and run this installer again"
fi

step "Starting VTT Chat"
# --remove-orphans: an update from before 0.5.2 leaves behind the stopped one-shot containers (media-init, models-init...)
# that the bundle no longer has. The models now download in the background, so this no longer waits for them.
docker compose up -d --wait --wait-timeout 600 --remove-orphans || {
  warn "the stack did not become healthy in time; recent logs:"
  docker compose ps || true
  docker compose logs --tail 30 backend caddy 2>/dev/null || true
  die "see the lines above; fix and run this installer again (it is safe to repeat)"
}

# Old versions' images pile up otherwise (a test server reached 52 images, 19 GB, and every image listing by a monitoring
# agent walked them all). Only after the new version is healthy, only VTT Chat's own images, and the version just replaced
# stays for a quick way back. An image a container still uses is refused by Docker and left alone.
if ((EXISTING)) && ((KEEP_IMAGES == 0)); then
  removed=0
  while read -r ref; do
    [[ -n $ref ]] || continue
    docker image rm "$ref" >/dev/null 2>&1 && removed=$((removed + 1))
  done < <(docker image ls --format '{{.Repository}} {{.Tag}} {{.ID}}' 2>/dev/null | old_images "$IMAGE_VERSION" "$PREV_IMAGE_VERSION")
  if ((removed)); then say "  removed $removed image(s) of older versions (kept: $IMAGE_VERSION${PREV_IMAGE_VERSION:+ and $PREV_IMAGE_VERSION}; --keep-images skips this)"; fi
fi

# The command everyone uses afterwards: a small launcher, so it works whichever bundle version is installed.
printf '#!/bin/sh\nexec "%s/vtt-admin" "$@"\n' "$DIR" > /usr/local/bin/vtt-admin 2>/dev/null && chmod 755 /usr/local/bin/vtt-admin || warn "could not link /usr/local/bin/vtt-admin; run it as $DIR/vtt-admin"

# ---------- 9. is it up? ----------
step "Checking it works"
local_ok=0 public_ok=0
for _ in $(seq 1 30); do
  if ((HTTP_MODE)); then
    curl -fsS --max-time 5 -H "Host: $DOMAIN:$PORT" "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && { local_ok=1; break; }
  elif ((TUNNEL)); then
    curl -fsS --max-time 5 -H "Host: $DOMAIN" "http://127.0.0.1/api/health" >/dev/null 2>&1 && { local_ok=1; break; }
  elif curl -fsS --max-time 5 -k --resolve "$DOMAIN:$PORT:127.0.0.1" "https://$DOMAIN:$PORT/api/health" >/dev/null 2>&1; then local_ok=1; break; fi
  sleep 2
done
if ((local_ok)); then say "  the server answers on this machine"; else warn "the server did not answer locally; check: docker compose -f $DIR/compose.yml logs backend caddy"; fi
if ((CFDNS)); then
  say "  waiting for the certificate from Cloudflare's DNS challenge (normally 1 to 3 minutes: Caddy adds a DNS record, waits for it to spread, then Let's Encrypt checks it)..."
  for _ in $(seq 1 48); do
    if curl -fsS --max-time 6 --resolve "$DOMAIN:$PORT:127.0.0.1" "$SITE_ORIGIN/api/health" >/dev/null 2>&1; then public_ok=1; break; fi
    sleep 5
  done
  if ((public_ok)); then say "  $SITE_ORIGIN has a valid certificate"; else warn "no certificate yet: check the token's rights and  vtt-admin logs caddy"; fi
elif ((HTTP_MODE)); then
  warn "plain HTTP: nothing here is encrypted. Use it only on a network you trust (a LAN or a VPN); anyone who can see the traffic can read passwords and sign-in codes."
elif [[ $DOMAIN != localhost ]] && ((TUNNEL == 0)) && ((PORT != 443)); then
  warn "$SITE_ORIGIN is on a non-standard port without the DNS challenge: Let's Encrypt can only check ports 80 and 443, so no valid certificate will be issued here. Re-run with --cloudflare-dns (your DNS on Cloudflare), or use --http on a trusted network."
elif [[ $DOMAIN != localhost ]] && ((TUNNEL == 0)); then
  say "  waiting for the secure certificate (up to 2 minutes)..."
  for _ in $(seq 1 24); do
    if curl -fsS --max-time 6 "https://$DOMAIN/api/health" >/dev/null 2>&1; then public_ok=1; break; fi
    sleep 5
  done
  if ((public_ok)); then say "  https://$DOMAIN works with a valid certificate"; else
    warn "https://$DOMAIN is not reachable with a valid certificate yet. This is usually DNS (not pointing here yet) or ports 80/443 blocked at your router or cloud firewall. It retries by itself; see the notes below."
  fi
fi

if ((public_ok)) && [[ $DOMAIN != localhost ]] && ((TUNNEL == 0 && HTTP_MODE == 0)) && enable_hsts .; then
  if docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1; then
    say "  browsers will now use HTTPS only for $DOMAIN (tls.d/hsts.caddy)"
  else
    rm -f tls.d/hsts.caddy; warn "could not turn on HTTPS-only (HSTS); the next update tries again"
  fi
fi

# ---------- 9b. the tale content level ----------
if [[ -n $CONTENT ]]; then
  if ./vtt-admin settings set ai.tale.content "$CONTENT" >/dev/null 2>&1; then say "  tale content: $CONTENT (change later: vtt-admin settings set ai.tale.content <clean|default|graphic>)"; else warn "could not set the tale content level; set it later: vtt-admin settings set ai.tale.content $CONTENT"; fi
fi

# ---------- 10. the first Admin ----------
CODE_OUT=""
if ((EXISTING)); then
  say "  existing accounts kept"
elif ((NO_ADMIN)); then
  say "  no Admin created (--no-admin). Make one with: vtt-admin user create <email> --name <name> --accept-consent --admin   then: vtt-admin user code <email> signin"
else
  step "Creating your Admin account"
  say "  (This records that you accept the recording notice; players see it before joining.)"
  if ./vtt-admin user create "$EMAIL" --name "$NAME" --accept-consent >/dev/null 2>&1; then say "  created $EMAIL (Admin)"; else say "  $EMAIL already existed; reusing it"; fi
  CODE_OUT=$(./vtt-admin user code "$EMAIL" signin 2>/dev/null | tail -1 || true)
fi

# ---------- done ----------
site="$SITE_ORIGIN"
cat <<EOF

${G}${B}VTT Chat is running.${N}

  ${B}Open${N}           $site
EOF
if [[ -n $CODE_OUT ]]; then
  cat <<EOF
  ${B}Sign in with${N}   the code ${B}${CODE_OUT}${N}   (works once, about 15 minutes)
                   On the site choose "Sign in", then "I have a sign-in code".
                   Need another? run:  vtt-admin user code $EMAIL signin
EOF
fi
cat <<EOF

${B}Ports${N} (firewall on this machine: $FW_NOTE)
  Your router or cloud provider's firewall must also let these through to this machine:
    ${WEB_PORTS// //tcp  }/tcp  7881/tcp  50000-50200/udp
  The website needs ${WEB_PORTS// / and }. Voice needs 7881/tcp and the UDP range, straight to this machine
  (not through Cloudflare); without them chat works but voice does not connect.

${B}Running the server${N}  (from any directory)
  vtt-admin status                          is everything healthy?
  vtt-admin user code <email> signin        a sign-in code for someone
  vtt-admin settings show                   every setting you can change
  vtt-admin help                            all commands
  cd $DIR && docker compose logs -f backend   what the server is saying
  cd $DIR && ./backup.sh                    a backup of everything (see the operator guide)

${B}Next${N}
  1. Open $site and sign in. You start with a sample campaign and you are its DM.
  2. In the app, make or rename your campaign and invite players (a link or a short code).
  3. Players open $site/download for the desktop app, or just use the web chat.
  4. Update later by running this installer again. Your data and settings stay.

Operator guide: $site/help/operator (also printed by: vtt-admin help)
EOF
if ((CFDNS)); then
  cat <<EOF

${Y}If the website goes through a Cloudflare Tunnel${N} (your line blocks 80/443): point its public hostname ${B}$DOMAIN${N} at
${B}https://$(hostname -I | awk '{print $1}'):443${N} with the origin server name ${B}$DOMAIN${N}; the certificate here is valid, so nothing is skipped.
Without a tunnel, point a DNS "A" record for $DOMAIN at this machine and open 80/443 instead (or keep the record proxied by Cloudflare).
EOF
elif ((TUNNEL)); then
  cat <<EOF

${Y}One step is yours:${N} in Cloudflare (Zero Trust > Networks > Tunnels) give your tunnel a public hostname ${B}$DOMAIN${N} with the service
${B}http://$(hostname -I | awk '{print $1}'):80${N} (this machine, if the tunnel runs elsewhere on your network), or run the tunnel from here:
  vtt-admin config set CLOUDFLARE_TUNNEL_TOKEN <token>   then:   cd $DIR && docker compose --profile tunnel up -d
(with the token service set to http://caddy:80). Voice does not use the tunnel: forward 7881/tcp and 50000-50200/udp to this machine.
EOF
elif ((HTTP_MODE)); then
  cat <<EOF

${Y}Plain HTTP:${N} nothing is encrypted, so keep this to a network you trust. In the desktop app, players type ${B}$SITE_ORIGIN${N} as the
server address (the ${B}http://${N} is needed). Browsers may hide features that need HTTPS.
EOF
elif ((public_ok == 0)) && [[ $DOMAIN != localhost ]]; then
  cat <<EOF

${Y}Not finished:${N} the secure address is not answering yet. Check that $DOMAIN points at ${PUBLIC_IP:-${detected:-this machine}}
and that ports 80 and 443 reach this machine, then run: vtt-admin status
EOF
fi
