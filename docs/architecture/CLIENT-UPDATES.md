# Client updates

> Direction change 2026-11-11: the server will pick the client build itself (newest patch of its MAJOR.MINOR, auto-approved) and can mirror installers from GitHub. See [VERSIONING-AND-DEPLOYMENT.md](VERSIONING-AND-DEPLOYMENT.md). The automatic feed (`UPDATES_SOURCE=github|mirror`, `updates sync`) is **built 2026-11-11 and unit-tested, not yet run against the live GitHub API from a deployed server**; the manual `updates publish` flow below still works and is the air-gapped path.

The tray app updates itself from **the server the player is signed in to** — the same self-hosted
box that runs their table. Decided with Andy 2026-11-08: auto-update **yes**; installs only on a click.

```mermaid
sequenceDiagram
  participant P as Player's tray app
  participant S as Operator's server (/updates)
  participant O as Operator
  O->>S: vtt-admin updates publish <dir> --version … --base-url …
  Note over S: installers + latest.json in UPDATES_DIR
  P->>S: GET /updates/latest.json  (15 s after start, then every 6 h)
  S-->>P: version, notes, per-platform URL + signature
  P->>P: newer than me? show a banner (Settings → Profile → App has a button too)
  P->>S: GET installer (only when the player clicks "Restart to update")
  P->>P: verify the signature against the public key compiled into the app
  P->>P: install, then restart (the supervisor restarts it at once)
```

## Why it is shaped this way

- **The signature is the trust, not the server or the transport.** The public key is in
  `tauri.conf.json`; a forged or tampered installer fails verification, so plain `http://` LAN servers
  are allowed (`dangerousInsecureTransportProtocol`) and the endpoint is static files.
- **The endpoint is the player's own server** (set at runtime from the saved server address), because
  every operator hosts their own players. It follows that the operator decides when players move to a
  new build; there is no central update server, in keeping with self-host-first.
- **Never restarts on its own.** A restart drops the player out of the room mid-session, so the app only
  _offers_ ("Version 0.3.0 is ready"), and installs on the click. A check that finds nothing, finds no
  server, or hits a server without updates is silent.
- **Cross-platform:** the updater is Tauri's own (`tauri-plugin-updater`), one code path for Windows,
  macOS and Linux.
- **With crash recovery:** after installing, the app exits with code 75; the supervisor
  (`supervisor.rs`) treats that as "start the new build now", not a crash.

## When an update is required (0.7.1)

The rule above ("never restarts on its own") stands. When the app and its server are on different MAJOR.MINOR, a
blocking screen stops the app and offers the matching update, and still installs only on the player's click; see
[VERSIONING-AND-DEPLOYMENT.md](VERSIONING-AND-DEPLOYMENT.md#the-app-stops-and-asks-for-the-update-071). The choice of feed also changes: an app that is a MAJOR.MINOR behind a
server running a pre-release reads the dev feed whether or not the player opted in to dev builds (`use_dev_feed` in
`updater.rs`), because only a dev build matches it.

## Channels: releases and dev builds (decided 2026-11-11)

Everyone is on the **release** channel unless they opt in. The channel is carried by the version name:
`0.4.0` is a release, `0.4.0-dev.2` / `-rc.1` is a dev build (semver pre-release, so `0.4.0-dev.9` sorts
below `0.4.0`).

| Feed on the server         | Holds                                                        | Read by                                                                 |
| -------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------- |
| `/updates/latest.json`     | the latest release                                           | every player, by default                                                |
| `/updates/dev/latest.json` | the **newer of** the latest dev build and the latest release | players who turned on Settings → Profile → App → **Include dev builds** |

Why the dev feed includes the release: a player testing `0.4.0-dev.3` must still be offered `0.4.0` when it
ships, and Tauri's updater reads one feed, so the server does the merge when you publish. `vtt-admin updates
publish` picks the channel from the version and keeps the files apart (`dev/` holds dev installers). The choice is
a per-machine preference (`updates.json` in the app's data folder), off by default, and turning it off does not
downgrade anyone: they simply stop seeing newer dev builds. How tags become builds is in
[RELEASING.md](../guides/RELEASING.md).

## Keys (do this once; do not lose it)

```bash
npx tauri signer generate --ci -p "" -w ~/.tauri/vtt-chat-updater.key   # private key + .pub
```

- The **public** key (`~/.tauri/vtt-chat-updater.key.pub`) is already in `tauri-client/src-tauri/tauri.conf.json`.
- The **private** key signs every release. **Back it up somewhere safe and never commit it.** If it is
  lost, installed apps can never update again (they only trust the old public key) and every player must
  reinstall by hand. The current key was generated **without a password** for convenience on the dev
  machine; generate one with a password (`-p`) before real releases and keep it in your password manager.
- Anyone with the private key can push code to every player's machine. Treat it like a production secret.

## Releasing

The steps below are the manual path. **CI now builds all three platforms from a tag** and attaches the signed installers to a draft release: see [RELEASING.md](../guides/RELEASING.md) (not yet run).

1. Bump the version in `tauri-client/src-tauri/tauri.conf.json` (and `Cargo.toml`).
2. Build the signed installers (needs `bundle.active: true`, the signing key in the environment):
   `TAURI_SIGNING_PRIVATE_KEY_PATH=~/.tauri/vtt-chat-updater.key npx tauri build` in `tauri-client/`.
   Do this on each OS you ship for (Windows, macOS, Linux); the bundler writes an installer plus a
   `.sig` file beside it.
3. Gather the installers and `.sig` files from the OSes into one folder and publish on the server:
   `vtt-admin updates publish <folder> --version 0.3.0 --base-url https://play.example.com/updates --notes "…"`
   (Compose: `docker compose cp <folder> backend:/tmp/rel && docker compose exec backend node backend/dist/cli/main.js updates publish /tmp/rel …`).
   An installer without a `.sig` is refused, not skipped.
4. `vtt-admin updates status` shows what players are being offered. Players see the banner within hours,
   or immediately via Settings → Profile → App → Check for updates.

## Status

Built and unit-tested: the `/updates` endpoint (incl. no directory listing, no path escape, no-cache),
`latest.json` generation and `updates publish/status`, the endpoint URL, the exit-75 restart rule, the
banner and the Settings button. **Not verified end to end**: a real signed installer being downloaded,
verified and installed (see BUILD-STATUS.md).
