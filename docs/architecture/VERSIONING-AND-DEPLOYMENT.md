# Versioning and server‑controlled deployment

Decided with Andy 2026‑11‑11. **Status: the rules are in force. Built 2026‑11‑11: the image workflow (`images.yml`, untried until the next tag) and the REST protocol handshake (`PROTOCOL_VERSION`, `x-vtt-protocol`, `426 update_required`, `GET /api/version`). Also built and unit-tested (not yet run from a deployed server against live GitHub): the server‑chosen client build and the mirror (`UPDATES_SOURCE`, `updates sync`, minisign verification of mirrored files, cleanup). Built 2026‑11‑12: the WebSocket check and the CI contract guard. Built 2026‑11‑11 (the sign-in half of web onboarding, [APP-SIGN-IN.md](APP-SIGN-IN.md)): browser-only app sign-in, the first change to bump `PROTOCOL_VERSION` (1 → 2, for 0.4).** The web onboarding / app sign‑in direction is recorded at
the end as intent only; it needs its own design pass.

## 1. Version numbers (in force now)

One version number per release covers the **server and the desktop app together**: the tag `v0.4.1` means
server 0.4.1 and client 0.4.1, and the container image tag equals it.

| Part      | Means                                                                                                                                                          | Compatibility rule                                                                   |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| **MAJOR** | A significant breaking change: a fundamental architectural change.                                                                                             | Client and server **must** match.                                                    |
| **MINOR** | Any change to the **API or signalling** between server and client (REST, WebSocket envelope, LiveKit token or metadata shape, recording or consent contracts). | Client and server **must** match.                                                    |
| **PATCH** | Bug fixes and changes that do not touch the wire: UI, window handling, installers, docs, internal refactors.                                                   | May **drift**: any client patch works with any server patch of the same MAJOR.MINOR. |

Practical consequences:

- **A change to `shared/` wire contracts bumps MINOR**, even if it feels small. If it does not touch the wire, it is
  a patch, however big the feature.
- **Pre‑1.0 (`0.y.z`):** SemVer allows anything to break before 1.0. We treat **`y` as the MAJOR tier** while we
  are on 0.x: a bump of `y` may be an API change _or_ an architectural one, and the match rule applies to `0.y`. From 1.0 the table above applies as written.
- **Pre‑release suffixes** (`-dev.N`, `-rc.N`, `-beta.N`) keep their meaning from
  [RELEASING.md](../guides/RELEASING.md): they sort below the release they lead up to and travel on the dev channel only.
  Compatibility is judged on MAJOR.MINOR alone, so `0.4.0-dev.3` talks to a `0.4.x` server.
- **Never reuse or move a tag.** A bad release is replaced by the next patch.

### The real check: a protocol integer

MAJOR.MINOR is for people. The machine check is a single integer, `PROTOCOL_VERSION`, in `shared/`, sent in the
client's handshake and returned by the server. It is bumped in the same change that changes a wire contract, and a
CI test fails if `shared/` contracts change while it (and therefore MINOR) stays put. Semver MINOR is then derived
from it, not remembered by a human.

**Built so far:** the app sends `x-vtt-protocol` on every REST call; the server answers `426 update_required` (with its version and protocol) on a mismatch and serves `GET /api/version` to anyone. Callers that send no header (browser pages, the admin CLI, and apps released before 0.4, which predate the header) are always served, so the check stops mismatched apps only from 0.4 on. The WebSocket is checked the same way: the app puts its protocol integer in the `auth` frame (`protocol`), and a mismatch gets an `error` frame `update_required` (same body as the REST 426: `serverVersion`, `serverProtocol`, `clientProtocol`) followed by a close; the app's sync client treats it as final (no retry) and the panels show the update strip. A missing `protocol` (the browser pages, apps before 0.4) is accepted, as for REST.

**The contract guard.** The wire contracts live in the backend (zod frame schemas, hub events, Express routes) and in `rust-sync` separately, so nothing in `shared/` can be hashed whole. `backend/src/lib/wire/contract.ts` instead builds a canonical description of what _is_ machine-readable (the client → server frame schemas as JSON Schema, the server → client event names, the REST route table with its mount points) and `contract.test.ts` hashes it and compares with the committed `shared/protocol.contract.json` (`{protocolVersion, hash, summary}`). It runs in the normal `npm test`, so CI fails when the contract changed without the file being refreshed. The fix is deliberate: bump `PROTOCOL_VERSION` (and MINOR; the Rust const too), then `npm run protocol:update`. The script refuses to run when the hash changed but `PROTOCOL_VERSION` did not, unless `--allow-same-version` is given (an additive field inside a minor that has not been released). **What it cannot see:** the _shape_ of REST bodies and event payloads (built inline, not declared as schemas): a change that only alters one of those still needs a human PROTOCOL_VERSION decision.

When they disagree:

- **Client older than the server** (the usual case after a server upgrade): the server answers with an
  _update required_ result naming the build to fetch. The app shows "Your server moved to 0.5: update to
  continue" and offers the update; it never fails silently and never half‑works.
- **Client newer than the server:** the app says the server needs updating and tells the player to ask their
  operator. It does not guess.

### The app stops and asks for the update (0.7.1)

When the app is on a different MAJOR.MINOR from its server, or the server refuses it (`426 update_required`), the
main window shows a **blocking "Update needed" screen** instead of a dismissible banner. The check runs at launch
(against the saved server, even before sign-in) and again whenever voice reconnects, from the public
`GET /api/version`. What the screen does:

- **App older than the server:** it looks for the matching build at once, then **asks**: "Update now" installs and
  restarts, and nothing installs until that button is pressed. On a `.deb` or `.rpm` install the package is installed through
  `pkexec`; with no `pkexec`, or a feed with no package in it, the button opens the download page instead. If the server has no matching build, or the check fails, it says
  so and offers "Check again".
- **App newer than the server:** it says to ask whoever runs the server to update it. There is nothing to install.
- **Never a trap:** Quit is always there, and on the sign-in screen "Use another server" closes the screen.
- **Dev-only protocol changes:** if the server runs a pre-release (`0.7.0-dev.1`) and the app is a MAJOR.MINOR behind,
  only a dev build speaks to it, so the app reads the **dev feed (and the `?dev=1` download page) even if the player
  never opted in**. Within the same MAJOR.MINOR a dev server does not pull release players onto dev builds. The
  server must be syncing dev builds (`UPDATES_INCLUDE_DEV`, or `updates publish`) for the dev feed to exist.
- **It protects only apps that already have it.** An app older than 0.7.1 still shows its old banner and updates
  by hand once; from 0.7.1 on, a protocol jump (0.8.0) is handled by this screen.

A server too old to have `/api/version`, or an unreachable one, blocks nothing. The Settings account section also
shows "App x · Server y". The 426 enforcement remains the real gate.

### What a patch may change

**A patch may add REST routes. Anything else is a wire change and needs a new MINOR and protocol version** (Andy,
2026-12-16). That keeps a newer app usable against an older server on the same minor:

- A new feature that needs a new event, frame, field on an existing body or enum value waits for the next minor, unless
  that shape was declared when the minor was released (0.9.0 declared what 0.9.1 to 0.9.4 need).
- After adding routes, refresh the contract with `npm run protocol:update -- --routes-only`. It refuses a removed route,
  any event change and any client frame change, and says which.
- **The guard cannot see inside an existing route's body or an event's payload.** Those are frozen too, and only review
  catches a change to them.
- An app shows a feature only when the server has it: `serverAtLeast(serverVersion, '0.9.2')` from `@vtt-chat-app/shared`.

## 2. The server decides which client build players use (built 2026-11-11)

Today the operator runs `vtt-admin updates publish` by hand ([CLIENT-UPDATES.md](CLIENT-UPDATES.md)). The target is
that the server works this out itself.

```mermaid
flowchart LR
  GH[GitHub release<br/>signed installers + .sig] -->|sync job| S[Server]
  S -->|"/updates/latest.json<br/>(URLs → GitHub or → itself)"| C[Tray app]
  C -->|download| SRC{source}
  SRC -->|github| GH
  SRC -->|mirror| S
```

- **Only builds matching the server's own MAJOR.MINOR are offered** (rule 1). The newest patch of that line is the
  one clients are told to use.
- **A feed from another line is withdrawn, not kept.** When nothing new can be offered (an upload in progress, a bad
  signature) the previous patch of the same line stays on offer, but after a MAJOR.MINOR upgrade the feed on disk
  belongs to an app this server will turn away, so the first sync removes it (and `downloads.json` once neither
  channel is left). A channel with no manifest answers `204`, which the Tauri updater reads as "up to date"; a `404`
  would be a failed update check. Nothing is removed when GitHub cannot be reached.
- **Until a line's first release, its dev build is offered to everyone** (with `UPDATES_INCLUDE_DEV` on; decided
  2026‑12‑16). The newest dev build is written to `latest.json` as well as the dev feed. The app's own rule (read the
  dev feed when its MAJOR.MINOR is older than a pre-release server's) gets a player onto `dev.1`, but from then on they
  are on the server's line and read `latest.json`, so without this they would never see `dev.2`. It is done on the
  server so it reaches apps already installed. A release of the line is never replaced by a dev build.
- **Patches are approved automatically.** When a new patch of the server's MAJOR.MINOR appears on GitHub the server
  starts offering it. Patches are bug fixes, and waiting for an operator to approve each one would leave players on
  known bugs. A new MAJOR.MINOR is never offered automatically: it is a deliberate server upgrade by the operator,
  and it comes with its own matching server image.
- **The same sync records the human-installable download per platform** (Windows setup/MSI, macOS `.dmg`, Linux
  AppImage plus `.deb`/`.rpm`) of the release it offers in `$UPDATES_DIR/downloads.json`, which feeds
  `GET /api/downloads`, the invite preview and the status page (explicit `CLIENT_URL_*` env values win). These are
  always GitHub URLs, even in `mirror` mode: the mirror holds only the signed updater files, mirroring every
  installer would cost disk for no verification gain, and the installers are public there anyway.
- The player still decides _when_ to install (the app offers, it never restarts mid‑session). The signature check
  in the app is unchanged and remains the trust anchor, so the server and the transport need not be trusted.

### Update source: an operator choice

`UPDATES_SOURCE` in the server config (the Compose default is `github`; code default is off unless set):

| Value                | Behaviour                                                                                              | Why you would pick it                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `github` (default)   | The manifest holds GitHub release URLs; players download from GitHub. Nothing is stored on the server. | Smallest footprint; fine for most groups.                                                               |
| `mirror`             | A sync job downloads the assets to the server and the manifest points at the server itself.            | Operators who do not want players reaching GitHub, or whose network blocks it; honours self‑host‑first. |
| (existing) `publish` | `vtt-admin updates publish <dir>` stays as the manual path.                                            | Air‑gapped installs, or testing a build that is not on GitHub.                                          |

Why a mirror at all: principle 1 (zero cloud reliance). GitHub is a third party, so the default path depending on
it is acceptable only because the operator can turn it off.

### The mirror sync job

- **Contents:** the Windows, macOS (arm64), AppImage, deb and rpm installers, their `.sig` files and the manifest.
  About six files per version.
- **Trigger:** a scheduled job (default daily) plus `vtt-admin updates sync` on demand.
- **Verify before storing:** each asset is checked against the updater public key (the same key compiled into the
  app) before it is moved into place. A failed or partial download is discarded and never served.
  Files are written to a temp name and renamed, so a half‑finished sync cannot corrupt what players are being served.
- **Scope:** only releases matching the server's MAJOR.MINOR. Dev builds are not mirrored unless the operator turns
  that on, and are pruned harder.
- **Cleanup (so space is not wasted):** after every sync, keep the **newest patch plus one previous patch** (for
  rollback) and delete the rest. `vtt-admin updates status` shows the source, what is kept, the disk used and the last
  sync result. Cleanup never deletes a version the manifest currently points at.

## 3. Container build workflow (designed, not built)

The server is shipped as OCI images built by CI from the same tag as the client.

- A release tag builds and pushes the server image(s) to GHCR tagged with the full version (`0.4.1`) and the line
  (`0.4`). The Compose bundle pins the full version.
- Because MAJOR.MINOR must match, **an operator moving to a new minor moves the whole stack**: the Compose bundle
  and its images together, with the migration notes in that release's CHANGELOG. A patch image can be taken on its own.
- Dev tags build images on a `dev` tag only; they never move `latest` or the line tag.
- Exact image split (one backend image or several), registry settings and the release‑workflow job layout are
  decided when this is built.

## 4. Onboarding and sign‑in through the web app (intent only, needs a design pass)

Recorded so the direction is not lost; do **not** build from this section. The sign-in half is now designed in [APP-SIGN-IN.md](APP-SIGN-IN.md) (decided 2026-11-11: the app has no sign-in form; proposal awaiting approval).

- **Invite link → web page** guides a new player through creating an account, then shows install instructions for
  their OS (detected in the page) and a download from the server's chosen source (§2).
- **The web app owns all auth and account security**, as VS Code and Claude Desktop do: the tray app is signed in by
  a browser hand‑off (a deep link with PKCE, plus a device‑code or QR fallback because deep links are unreliable on
  Linux/Wayland AppImage). The server can then change sign‑in methods (password, email code, OIDC) without a client release.
- **Preconfiguration** cannot be baked into an installer. The page's last step is an "Open VTT Chat" button that
  hands the server URL and a one‑time code to the installed app.
- **Mobile:** open the page, finish setup, manage account security and basic profile (name, avatar) in the browser.
  The install screen shows add‑to‑home‑screen steps for Android or iOS, then explains installing the desktop app
  for actual games.
- Touches [SIGN-IN-OPTIONS.md](SIGN-IN-OPTIONS.md), [JOIN-FLOW.md](JOIN-FLOW.md) and
  [MOBILE-WEB-APP.md](MOBILE-WEB-APP.md); those need reconciling when this is designed.
