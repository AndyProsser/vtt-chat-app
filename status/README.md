# status

The public, read-only status page — see [CLAUDE.md §6](../.claude/CLAUDE.md).

**Status:** built; served by the backend (see [OPERATOR-GUIDE.md](../docs/guides/OPERATOR-GUIDE.md)).

## Responsibilities

Display, with no login required:

- LiveKit / backend / Redis / Postgres health
- **Records pipeline health** — AI queue depth, last job result, Egress status
- Number of connected players
- Whether a recording is currently active
- Download links for the Windows, macOS, and Linux clients

Purpose: a DM can post one link and a player can go from "never heard of this" to "installed and connecting"; an operator can see at a glance whether the records pipeline is healthy. (The old "current map / campaign / room" fields are gone with the DDB coupling.)

## Tech

React 19 + Radix UI + TypeScript, npm workspace package, served by `backend/` through Caddy. Light/dark follows the OS.

## Folder Layout

Per [docs/CONVENTIONS.md](../docs/CONVENTIONS.md):

```text
src/
├── components/
├── hooks/
├── consts/
├── types/
├── styles/
├── lib/           # health-check polling, download link config
└── index.ts
```

## Depends On

- `shared/` — health/status payload types
- `backend/` — the health/status endpoints this page polls

## What it shows

Services (including transcription and summaries on a server with the AI on), players and recording, where the AI
processing runs (Local, Offloaded, Cloud or Disabled, as pills with a one-line hover explainer) and how its queue is
going, and system load (CPU, memory, disk). The data is `GET /api/status`, which anyone can read: it
carries states and whole percentages only, never addresses, model names or error text. Remote AI backends are asked
whether they answer at most once a minute, however often the page is loaded, and one that doesn't is shown as Offline
without making the server unhealthy (a GPU box that is asleep is normal).
