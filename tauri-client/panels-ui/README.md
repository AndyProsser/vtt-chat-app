# panels-ui

React 19 + Radix UI + Zustand panels, served as **local pages** by the Tauri app — no injection, no Shadow DOM, no remote content. Light/dark follows the OS.

**Status:** built: the chat, handouts, loot, history, campaign, soundboard and settings panels, as the app's own local pages.

## What it holds

- Connection / roster / mute / channel switcher
- Chat and whispers, handouts, loot drops
- History and AI summaries
- RSVP / upcoming sessions
- DM soundboard, party split, recording control (DM only)
- A connection-status screen for the DM/Admin (stability, jitter, latency per player)

Pure UI: it talks to the Rust core over Tauri IPC, and the core owns the audio and the server connection. A panel hydrates from a snapshot every time it opens and does nothing while hidden.

## Folder Layout

Per [docs/CONVENTIONS.md](../../docs/CONVENTIONS.md):

```text
src/
├── components/
├── hooks/
├── consts/
├── types/
├── styles/        # Radix theme tokens; light/dark follows the OS
├── lib/           # stores, Tauri IPC client, API client
└── main.tsx       # mounts <PanelRoot /> into index.html
```

## Depends On

- `shared/` — cross-module contracts (IPC payloads and event names today; campaign/recording shapes later)
