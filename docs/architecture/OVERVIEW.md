# Architecture Overview

Entry point for how the pieces fit together. It expands [CLAUDE.md §3 (Mono-Repo Structure)](../../.claude/CLAUDE.md)
into a system diagram and per-module responsibilities; CLAUDE.md remains the source of truth for
constraints.

**Status:** current as of 0.7.x; what is built against what has run is in [BUILD-STATUS.md](../BUILD-STATUS.md), and the plan is in [ROADMAP.md](../../ROADMAP.md).

## Why it is built this way

The group's real behaviour is "everyone sits in one Discord channel with open mics", and the valuable missing piece is **records and AI summaries**. So the app is audio first, with no embedded browser and no coupling to any VTT. The earlier browser-overlay design is in [docs/archive/](../archive/README.md).

## System Diagram

```mermaid
flowchart LR
    subgraph Clients["Client devices"]
        subgraph Desktop["Tray app (tauri-client/)"]
            Tray["Tray icon + state\n(live / muted / recording)"]
            Core["Rust core\nsrc-tauri + rust-livekit"]
            Audio["Audio engine\ncapture, AEC, NS, mixer,\nper-player gain"]
            Cue["Local cue player\n+ soundboard"]
            Panels["React panels\n(panels-ui)"]
            Tray --- Core
            Core --- Audio
            Core --- Cue
            Panels <-->|"Tauri commands / events"| Core
        end
        Mobile["Mobile SPA (web/)\nmessages, RSVP, handouts"]
    end

    subgraph Server["Your server: Docker Compose on a VM (or native, for advanced users)"]
        Caddy["Caddy\nTLS + reverse proxy"]
        API["backend\nExpress API + WebSocket"]
        PG[("Postgres")]
        Valkey[("Valkey")]
        LK["LiveKit SFU\nrooms: General / Campaign / party splits"]
        Egress["LiveKit Egress\nper-speaker tracks"]
        Store[("Local object storage\nrecordings, handouts")]
        Pipe["ai/ worker\nffmpeg → Whisper.cpp → summarise"]
        LLM["Ollama\nlocal LLM"]
        Status["status/\npublic status page"]
        CLI["Admin CLI\nsystem-level only"]
    end

    Core -->|"HTTPS + WSS"| Caddy
    Mobile -->|"HTTPS + WSS"| Caddy
    Caddy --> API
    Caddy --> Status
    API --> PG
    API --> Valkey
    API -->|"room tokens,\nrecording start/stop"| LK
    Core <==>|"WebRTC audio (UDP)"| LK
    Mobile <==>|"WebRTC audio"| LK
    LK --> Egress --> Store
    Store --> Pipe --> LLM
    Pipe --> PG
    CLI -.->|"backup, health, restart"| API
    CLI -.-> PG
    CLI -.-> LK

    subgraph Optional["Optional adapters (advanced users, never required)"]
        CFTurn["Cloudflare TURN"]
        CFSFU["Cloudflare Realtime SFU"]
        CloudAI["Cloud LLM / transcription"]
        Pages["Cloudflare Pages (SPA hosting)"]
        DDB["D&D Beyond\npublic character pages"]
    end
    Core -.->|"ICE relay"| CFTurn
    Pipe -.->|"opt-in"| CloudAI
    API -.->|"character import"| DDB
    Mobile -.-> Pages
    LK -.- CFSFU
```

Solid lines are the default install. Dotted lines into the **Optional** box are adapters an
operator can switch on; the system must work with all of them off.

## Module Responsibilities

- **`tauri-client/src-tauri/`** — the Tauri shell: tray icon and state, floating panel windows,
  global hotkeys, autostart, auto-update, crash recovery, and the Tauri command bridge to
  `rust-livekit`. Loads only local pages; no remote origins.
- **`tauri-client/rust-livekit/`** — the audio engine and LiveKit client: capture, echo
  cancellation, noise suppression, mixing, per-player gain, group routing, the local cue/soundboard
  player, and room connection with auto-rejoin. Runs once per app instance and is independent of
  any window.
- **`tauri-client/panels-ui/`** — React + Radix panels: chat/whispers, handouts, loot, RSVP, history,
  DM soundboard and party controls. Pure UI; talks to the Rust core over Tauri IPC and to the
  backend through the core's connection.
- **`web/`** — mobile-first pages: the invite page (`/join`) and the **phone app** (`/app`: chat, whispers, sessions and RSVP, handouts, history; no voice) — see [MOBILE-WEB-APP.md](MOBILE-WEB-APP.md).
- **`ui-kit/`** — the fonts, typography tokens, per-language font table, shared icon meanings and reading switches that `panels-ui/` and `web/` both use, so the two clients cannot drift. React, presentation only; the wire contract stays in `shared/`. See [ICONOLOGY.md](ICONOLOGY.md).
- **`backend/`** — Express API and WebSocket layer: identity and campaign access, LiveKit tokens,
  channels, chat, handouts, loot, scheduling, recording control and state, the records API, the
  status endpoints and client downloads. Also hosts the Admin CLI.
- **`ai/`** — the records pipeline worker: transcode, transcribe (Whisper.cpp), diarize by track,
  summarise (Ollama). Consumes recordings the Egress wrote; writes transcripts and summaries.
  Core, not optional — see [RECORDING-AND-SUMMARIES.md](RECORDING-AND-SUMMARIES.md).
- **`ddb/`** — optional D&D Beyond character import from public pages. Not in the default install's
  critical path.
- **`status/`** — the public, read-only status page.
- **`shared/`** — cross-module TypeScript types and contracts so the backend, panels, SPA and
  status page don't redefine the same shapes.
- **`livekit/`** — LiveKit server and Egress configuration and helper scripts.
- **`infra/`** — Ubuntu deployment: install script, systemd units, config generation.

## Lore Import (0.9.1)

The backend keeps a DM's sources and serves the review; the worker does the reading. One job turns files into text
(Word, PDF, narration through Whisper), another reads the text with the model and leaves suggestions. Nothing the model
says reaches the campaign until the DM accepts it, except memory entries for names that are in the material word for word
and new to the campaign; handout text and loot names are only ever cut out of the source.

```mermaid
flowchart LR
  DM["DM's app"] -->|sources| B["backend"]
  B -->|lore-read| W["worker"]
  W -->|text| S[("lore_sources")]
  DM -->|Build| B
  B -->|lore-build| W
  S --> W
  W -->|suggestions| R[("lore_items")]
  R -->|accept or skip| B
  B --> C["notes, memory, handouts, loot"]
  S -->|DM only| Q["Recall"]
```

## Data Flow Notes

- **Audio never routes through the backend or a webview.** `rust-livekit` talks to the LiveKit SFU
  directly over WebRTC. The backend issues tokens and holds metadata.
- **Recording state is server truth.** It is saved in Postgres (`recordings`, `recording_events`,
  `recording_consents`) before any change is announced, and restored from there after a restart;
  clients render it and play the consent cue from it. See [RECORDING-AND-SUMMARIES.md](RECORDING-AND-SUMMARIES.md).
- **Clients are caches.** Domain state is replaced wholesale from snapshots on reconnect — see
  [STATE-AND-RESILIENCE.md](STATE-AND-RESILIENCE.md).
- **Transport and ports** are in [DEPLOYMENT-AND-TRANSPORT.md](DEPLOYMENT-AND-TRANSPORT.md).
- **The Admin CLI never touches gameplay data** — only system-level operations
  ([CLAUDE.md §7](../../.claude/CLAUDE.md)).

## Decided vs. open

| Decided                                                                                    | Source                 |
| ------------------------------------------------------------------------------------------ | ---------------------- |
| Audio only, tray app, Rust owns audio, no injected pages                                   | 2026-10-29 direction   |
| Self-host first, zero cloud reliance; Cloudflare / cloud AI are optional advanced adapters | Andy, 2026-11-05       |
| Recording is **server-side** (Egress, per-speaker tracks)                                  | Andy, 2026-11-05       |
| Records + AI summary are **core**, not a plugin                                            | Andy, 2026-11-05       |
| Operator opens UDP for voice traffic                                                       | Andy, 2026-11-05       |
| Self-hosted LiveKit as the SFU                                                             | follows from the above |
| Local-first Whisper.cpp + Ollama                                                           | follows from the above |

| Open (tracked in [.claude/intent.md](../../.claude/intent.md))    |                                                                          |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Identity and access model without DDB                             |                                                                          |
| Whether DM markers stay in scope                                  |                                                                          |
| Client ↔ server sync protocol (revive archived "Plan B"?)         |                                                                          |
| ~~Container bundle for other self-hosters?~~                      | Decided 2026-11-07: Docker Compose is primary, native for advanced users |
| Per-platform audio findings (AEC quality, device release on mute) |                                                                          |
| ~~Mobile SPA scope: listen/talk, or messages only?~~              | Decided 2026-11-10: messages only; voice stays in the tray app           |
