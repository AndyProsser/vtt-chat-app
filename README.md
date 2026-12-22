# VTT Chat App

> Self-hosted voice, chat and **session records with AI summaries** for tabletop groups. A tiny tray app for players, a mobile web app, and a server you run yourself — no cloud account required.

## Why this exists

A tabletop story is told once, out loud, and then it is gone. Online groups have it worse: the game is on one screen, the dice and sheets on others, and everyone talks over an open Discord channel that forgets the evening the moment it ends. Whoever kept notes (usually the DM, after a long night of running the game) is the only memory the campaign has.

VTT Chat App is the missing piece that sits **beside** whatever virtual tabletop you already use (D&D Beyond Maps, Foundry, Roll20, even paper) and pulls the table together: open-mic voice that stays out of the way, a little chat, handouts and loot, a DM soundboard, and your characters' sheets a glance away. It runs on a server **you** own, so your group's voices and stories stay yours.

### And then the Bard tells the tale

The part nothing else gives a table: **it remembers the session for you.** The server records each speaker on their own track, turns the talk into text on your own hardware, and then a small crew of AI roles goes to work. A **scribe** keeps the facts: what happened, who did what, what was left hanging. A **Chronicler** writes the DM's notes for next time, and a campaign **memory** carries the names and places from one session to the next. A **bard** retells the evening as a short tale of the party's adventure, the fumbles told as proudly as the feats, so that on the morning after, everyone gets to read how legendary (or ridiculous) they were.

- **Players read the tale.** The DM also gets a private brief: the key points, the open threads and what to prepare next, with links to the earlier sessions that touched the same people and threads (0.8.4).
- **The tale may interpret; the record may not.** The bard is allowed to tell the evening as a story. The scribe's notes, the DM's brief, Recall and the campaign memory state only what was said or written, each traced back to the moment it came from.
- **The crew checks itself (0.8.3).** The pipeline rereads its own notes and tales against the transcript, repairs what it can through other models or smaller bites, and tells the DM what it could not resolve.
- **Moments, not minutes (0.8.4).** The tale prompts look for the beats a table remembers — a natural 20 that saves the party, a wrong spell that heals, a line someone said — and set the spoken line as a quote.
- **Pick your storyteller.** Each campaign chooses its bard: the grandiose Tavern Bard, the exact Dry Historian, the unreliable Tipsy Minstrel, the Wry Jester or the Bored Court Scribe. Each has its own voice. The voices are built and unit-tested; the 0.8.4 tale prompts have not yet been read back after a real session (see [what is proven](docs/READINESS.md)).
- **Recording is never a secret.** Every recording starts with a visible and audible cue, and private talk is never recorded.

### Recall, and a memory that grows

The players decide to visit the random trader from three sessions ago. What was his name? **Recall** is the DM's answer, mid-session: open it from the tray or a hotkey, describe what you remember ("the trader with the cart"), and it shows the matching people, places and things, then the actual moments, quoted with the session and time, the note, handout or chat they came from. It searches everything the campaign holds — transcripts, notes, DM Notes, handouts and their PDFs, and table chat (with imported lore arriving in 0.8.5) — by meaning as well as by exact name, and it answers in under a second on an idle CPU-only server: it finds memories, it does not write answers, so no GPU or cloud is needed. Whispers and private talk are never searched. It also opens the source at the right page, heading or moment.

Behind it, the campaign **memory grows into a graph**: people, places, things and story threads, linked by one-line relations, with every fact traced back to where it was said. Anything the DM recalls is remembered for next time. **The memory grew in 0.8.2:** one search behind both Recall and History; relations and open threads on memory entries; names suggested from what the table has already met; and a small, ranked slice of the campaign for each AI role instead of an ever-growing pile, so the hundredth session costs about what the tenth did. Recall is DM-only, and the operator can switch it off or choose where it runs. **Since 0.9.1:** Lore Import starts a new campaign or catches an old one up from text, notes or audio.

Where the project stands is in the [roadmap](ROADMAP.md) (the latest release is 0.9.4, on protocol 7: LiveKit's security release and small previews of handout pictures; 0.9.3 was character portraits, session records that notice how the party came out, and a clear message when the server is down; 0.9.2 was Lore Import's review in four stages, Stream Deck status keys and `vtt-admin connections`; 0.9.1 was Lore Import itself), the [changelog](CHANGELOG.md) and [what is built and verified](docs/BUILD-STATUS.md). The [readiness list](docs/READINESS.md) is the honest go/no-go for a real table: the pipeline is measured on long synthetic sessions and fault-injection runs, but the 0.8.3/0.8.4 changes have not yet been read back after a real one. The rest of this page is how to run it.

<p align="center">
  <img src="docs/images/screens/desktop-table-gm.png" alt="The desktop app during a session: the table down the left, chat with in-character lines, a whisper and a loot drop, and a recording running" width="310">
  <img src="docs/images/screens/desktop-history.png" alt="Session history: the tale of the session, written by the local AI" width="250">
  <img src="docs/images/screens/phone-chat.png" alt="The phone web app showing the same table" width="205">
</p>
<p align="center">
  <img src="docs/images/screens/desktop-soundboard.png" alt="The DM's sound drawer in another theme: character voices, scenes, and favourite and recent effects" width="310">
  <img src="docs/images/screens/operator-console.png" alt="The operator's console: vtt-admin status and listings" width="470">
</p>

<sub>Simulated screenshots: the real screens, drawn from a test table and set in a plain frame; the tale is real output of the local AI. More in the <a href="docs/guides/PLAYER-GUIDE.md">player guide</a>; how they are made: <a href="scripts/screenshots/README.md">scripts/screenshots</a>.</sub>

---

## Quick Start (for a DM)

You need a small Ubuntu Server (a VM is fine: 4 vCPU and 8 GB of memory is enough, even with recording; 16 GB is
comfortable), a domain name, and the ability to open a few ports. About half an hour. Buying or reusing a machine? See the [hardware guide](docs/guides/HARDWARE.md).

1. **Point a domain at the server.** Add a DNS "A" record (for example `vtt.example.com`) pointing at the server's public IP. The
   website may sit behind Cloudflare's proxy; voice goes straight to the server.
2. **Open the ports** at your router or cloud firewall: `80/tcp` (certificates), `443/tcp`, `7881/tcp` and a UDP range for voice (default `50000-60000/udp`; narrow it for a small group in `.env`). The [port table](docs/architecture/DEPLOYMENT-AND-TRANSPORT.md#ports-the-operator-must-provide) has the details and the optional TURN fallback.
3. **SSH in and run one command.** On a minimal Ubuntu install `curl` may be missing: `sudo apt-get update && sudo apt-get install -y curl` first (the installer then adds anything else it needs, such as `nano`). It asks for your domain and email, installs everything (Docker included) and prints a sign-in code:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/AndyProsser/vtt-chat-app/main/infra/get.sh | sudo bash
   ```

4. **Sign in** at `https://your-domain`, choose "I have a sign-in code", and you are in with a starter campaign where you are the DM.
5. **Invite your players** from the app (a link or a short code). They can use the web chat straight away, or install the desktop app
   from `https://your-domain/download` for voice.
6. **Record a session** (optional): re-run the installer with `--with-records`, or see
   [turning on recording](docs/guides/OPERATOR-GUIDE.md#turn-on-recording-and-ai-summaries). A recording is always announced to the table.

Afterwards `vtt-admin` works from any directory: `vtt-admin status`, `vtt-admin user code <email> signin`, `vtt-admin logs`,
`vtt-admin backup`, `vtt-admin update`. Everything else is in the **[operator guide](docs/guides/OPERATOR-GUIDE.md)**.

## What Is This?

The usual way a group plays online: everyone joins one Discord channel and leaves their mics open. That works. What it doesn't give you is a record of what happened. VTT Chat App keeps the same open-mic experience and adds that record.

- **Open-mic voice that stays out of the way.** A system-tray app, hidden ~90% of the time, with near-zero idle CPU, auto-rejoin, autostart and a tray icon that always shows whether you're live, muted or being recorded.
- **Session records are core.** The server records each speaker separately, transcribes with Whisper, and then the AI roles write it up: a _scribe_ notes what happened, big and small, a _Chronicler_ prepares the DM's brief, a campaign memory remembers who and where, and a _bard_ retells it as a short heroic tale with dry wit (the fumbles told as proudly as the feats) for the session, each chapter and each hero. The pipeline checks its own notes and tales against the transcript and repairs what it can (0.8.3), and finds the moments worth remembering (0.8.4). Every recording starts with a visible, audible consent cue.
- **The tale is what the table reads.** Players get the tales. The DM also gets a private brief (key points, open threads, what to prepare next, links to earlier sessions) and the scribe's full notes on a tab of their own. The word-for-word transcript is a diagnostic view for the DM, not something players see.
- **A memory, not a folder of summaries.** Recall and the campaign memory are one searchable graph with provenance. What the DM recalls is remembered for the next session, and each AI role gets a small ranked slice of it rather than the whole history (0.8.2).
- **Lore Import (0.9.1).** Bring the notes you already have: the AI reads your material (text, documents, or audio narrated and transcribed) and suggests template notes, memory, draft handouts and loot. Nothing changes until the DM accepts it, in stages, and the names keep the capitals your material gives them.
- **Runs on modest hardware.** No GPU needed: a 4-core desktop from 2014 transcribes at about a quarter of the length of the speech and writes the summaries in minutes, all on CPU. A 2010 server without AVX can still transcribe, but its summaries take many hours, so it is best avoided; a GPU, yours or one on your LAN, makes it much faster ([hardware guide](docs/guides/HARDWARE.md)).
- **Self-host first.** One VM or server, **Docker Compose** (or a native install for advanced users), **no cloud account**. LiveKit, recording, Whisper and an LLM run on your box — or Whisper/the LLM can point at a GPU machine you own. Anyone can deploy their own instance.
- **Cloud is optional.** Cloudflare (TURN, SFU, Workers AI, Pages), Claude or OpenAI for the summaries, and cloud transcription are _advanced-user adapters_, off by default and never required.
- **Minimal table tools.** DM/player whispers, handouts and images, loot drops, a DM soundboard, party splits, and session reminders with RSVP. The DM can speak as a character (`/npc`), take a player aside for a private word, and ask an open microphone to mute.
- **Help built in.** `/help` opens the guide for your role, served by your own server so it always matches its version.
- **Campaigns are private.** A designated DM and access control per campaign, plus a General channel.
- **Private by design, and honest about it.** Recording is announced, whispers and private channels are never recorded or searched, and the archive holds the cleaned voice the table heard, not a separate raw microphone copy. Soundboard scenes and effects stay live and out of the recording, unless an operator explicitly opts the soundboard's own audio in. Nothing leaves your server unless you enable a cloud adapter.
- **Not tied to a VTT.** It works alongside whatever you play on — D&D Beyond, Foundry, Roll20, or paper. (Optional D&D Beyond character import is built: paste a public character link.)

## How Light Is It?

You leave a voice app running for a four-hour session, next to a game that is probably in a browser tab. So memory and CPU matter, and this app is built to be small: it is a tray app that serves **only its own pages**, never a web browser or remote content, and **Rust owns the audio** (capture, echo cancellation, mixing and playback never touch a web view). A panel's window is **destroyed when you close it**, not hidden, so nothing runs for a closed panel.

Measured with the scripts in [`scripts/test/`](scripts/test/README.md) (same method on every OS; run them yourself):

| App and state                                         | Processes | Memory                                                                                          | CPU at idle |
| ----------------------------------------------------- | --------: | ----------------------------------------------------------------------------------------------- | ----------- |
| **VTT Chat, Windows, in the tray, panels closed**     |         2 | **about 8 MB** (Task Manager)                                                                   | 0%          |
| **VTT Chat, Windows, window open, no interaction**    |        10 | **189 MB** avg (private working set)                                                            | 0.00%       |
| **VTT Chat, Windows, opening and closing everything** |         8 | **212 MB** avg, 316 MB peak                                                                     | 0.21%       |
| **VTT Chat, Linux, a panel open**                     |         4 | **174 MB** (PSS)                                                                                | 0.01%       |
| Discord, Linux (Flatpak), window open, settled 90 s   |         8 | **780 MB** (PSS)                                                                                | 1.57%       |
| Discord, Windows, as we see it                        |         — | about 400 MB on a good day, over 2 GB on a bad one; about 290 MB for the newer optimised client | —           |
| TeamSpeak, Mumble and other voice apps                |         — | not measured by us                                                                              | —           |

**What this says, and what it does not:**

- **In the tray, where players leave it about 90% of the time, it is a rounding error: single-digit megabytes.** Opening a window starts the system's web view (WebView2 on Windows, WebKitGTK on Linux), and that is where the memory goes: **roughly 190 to 210 MB on Windows and 175 MB on Linux** while a window is open, given back when you close it.
- That is **well under Discord on the same machine (about a fifth of its Linux footprint) and about half of what Discord's newer client is reported to use on Windows**, with next to no idle CPU. We would not call it "tiny" with a window open: it is a web view, and a web view costs that much.
- The Discord figures marked "as we see it" are the maintainer's own observations and the vendor's claims for the newer client, **not** measured with these scripts; the Linux Discord row is measured with them. Do not read the Linux and Windows rows against each other: different systems and web views. The honest comparison is the same script, same state, on your machine.
- We have not measured **macOS**, and have not measured TeamSpeak or Mumble, so the table gives no number for them. Measure the apps you use: it takes a minute per state.

Unlike general voice apps, this one is built for tabletop play: a DM-controlled soundboard, party splits with private talk, loot, and a searchable record of every session with AI summaries.

## Tech Stack

- **Desktop client** — Tauri tray app (Rust + React panels)
- **Audio / WebRTC** — Rust audio engine + LiveKit client, native and in-process (never in a webview)
- **UI** — React 19 + Radix UI + Zustand + TypeScript; light/dark follows the OS
- **Backend** — Node.js + Express + TypeScript
- **Realtime / recording** — LiveKit server + Egress (native binaries)
- **Records pipeline** — ffmpeg, Whisper.cpp (`small.en`, quantised, on CPU), Ollama (`qwen3.5:4b` by default, on CPU), all local by default
- **Recall index** — PostgreSQL full-text and pgvector embeddings, searched together
- **Database / cache** — PostgreSQL, Valkey (Redis protocol)
- **Reverse proxy** — Caddy
- **Deployment** — Docker Compose on a VM/server (primary); native Ubuntu services under systemd for advanced users

See [CLAUDE.md §4](.claude/CLAUDE.md) for code conventions.

## Repository Structure

```text
vtt-chat-app/
├── backend/               # Node.js/Express API + WebSocket + system-level CLI admin
├── livekit/               # LiveKit server + Egress config and helpers
├── tauri-client/          # Cross-platform Tauri tray app
│   ├── src-tauri/         # Rust: tray, panels, hotkeys, autostart, updater
│   ├── rust-livekit/      # Rust: audio engine + LiveKit client + cue player
│   ├── rust-sync/         # Rust: WebSocket client (presence, chat, resume/replay)
│   └── panels-ui/         # TS/React panels
├── web/                   # Invite page and the phone app (/app)
├── ai/                    # Records pipeline: transcode, Whisper, diarize, summarise
├── ddb/                   # OPTIONAL D&D Beyond character import
├── status/                # Public status page (React + Radix)
├── shared/                # Cross-module TS types, event contracts, validators
├── ui-kit/                # Fonts, typography, language fonts, shared icons and the guide renderer
├── scripts/               # Dev, sound, help-build and screenshot tooling
├── infra/                 # Ubuntu deployment scripts + systemd units
└── docs/                  # Architecture and setup (docs/archive/ = legacy design)
```

Each module has its own `README.md` describing its purpose and current status.

## Documentation

- [docs/guides/OPERATOR-GUIDE.md](docs/guides/OPERATOR-GUIDE.md) — install, configure, operate, back up, update and fix a server (draft)
- [docs/guides/PLAYER-GUIDE.md](docs/guides/PLAYER-GUIDE.md) and [DM-GUIDE.md](docs/guides/DM-GUIDE.md) — joining a table, voice, chat, handouts, loot, recording, and the DM's tools (draft; also served by each server at `/help`)
- [docs/guides/INSTALLING-THE-APP.md](docs/guides/INSTALLING-THE-APP.md) — installing the desktop app on Windows, macOS and Linux, and the first-run warnings
- [CLAUDE.md](.claude/CLAUDE.md) — full architecture spec and build constraints
- [ROADMAP.md](ROADMAP.md) — staged build order
- [CHANGELOG.md](CHANGELOG.md) — what each release changed, for players and operators
- [CONTRIBUTING.md](CONTRIBUTING.md) — how to contribute, PR process
- [DEVELOPING.md](DEVELOPING.md) — local dev environment setup
- [docs/architecture/OVERVIEW.md](docs/architecture/OVERVIEW.md) — system diagram + module responsibilities
- [docs/architecture/RECORDING-AND-SUMMARIES.md](docs/architecture/RECORDING-AND-SUMMARIES.md) — recording, consent cue, transcription, summaries
- [docs/architecture/DEPLOYMENT-AND-TRANSPORT.md](docs/architecture/DEPLOYMENT-AND-TRANSPORT.md) — self-host topology, ports, TURN, optional cloud adapters
- [docs/architecture/STATE-AND-RESILIENCE.md](docs/architecture/STATE-AND-RESILIENCE.md) — state boundaries and recovery rules for long sessions
- [docs/architecture/QUALITY-VALIDATION.md](docs/architecture/QUALITY-VALIDATION.md) — the two instruments: the synthetic fault-injection suite (planted errors, secret-leak canaries) and real-table reading, with the 0.8.3 stress campaign and its scoring
- [docs/tracker/](docs/tracker/README.md) — the frozen wire contracts and the release plans they hold
- [docs/READINESS.md](docs/READINESS.md) — the go / no-go list for switching a real group over, with the evidence for each bar
- [infra/compose/remote-ai/](infra/compose/remote-ai/README.md) — run Whisper (and Ollama) on a GPU machine for a server that has none
- [docs/CONVENTIONS.md](docs/CONVENTIONS.md) — folder/style conventions in detail
- [docs/archive/](docs/archive/README.md) — the previous (DDB-overlay) design, kept for reference

## Self-Hosting at a Glance

You will need a server you control (VM or host) running Ubuntu, a domain name for TLS, and the ability to open a **UDP port range** for voice. You do not need a Cloudflare account or a cloud LLM. Docker Compose is the recommended install; a native install is available for advanced users. Both installs are in [infra/](infra/README.md) (Compose: [infra/compose](infra/compose/README.md); native: [infra/install.sh](infra/install.sh)); the topology and port table are in [DEPLOYMENT-AND-TRANSPORT.md](docs/architecture/DEPLOYMENT-AND-TRANSPORT.md).

## Recording & Privacy

Recording is server-side and always announced: every client plays a "recording in progress" cue when it starts, late joiners hear it before their audio is captured, and the tray icon shows a recording state. Whispers, private channels and paused talk are never recorded, transcribed or searched. Players read the tales; the DM's brief, the scribe's notes and the transcript stay with the DM.

**What a recording holds.** The archive copies the published voice track, so it holds what the table heard — echo-cancelled, levelled and tone-shaped, with the character voice if one was on — never a separate raw microphone copy. "Raw", where the docs use it, means untranscoded. The soundboard is live: scenes and effects never enter the recording, and only a cue's name can be noted as metadata (the scene cue, by default, as `RECORD_CUES` chooses). An operator can opt the soundboard's own audio into a recording with `RECORD_SOUNDBOARD=1`.

Nothing leaves your server unless you explicitly enable a cloud adapter. The server's containers run with minimal privileges, a site with a real certificate tells browsers to use HTTPS only, and recording retention is yours to set. Details in [RECORDING-AND-SUMMARIES.md](docs/architecture/RECORDING-AND-SUMMARIES.md).

## Prior Art

This project descends from [vtt-chat](https://github.com/AndyProsser/vtt-chat) and [vtt-chat-extension](https://github.com/AndyProsser/vtt-chat-extension) (both archived), and from its own first design — a Tauri browser that embedded D&D Beyond (see [docs/archive/](docs/archive/README.md)). Each step was a deliberate simplification. See [CLAUDE.md §15–16](.claude/CLAUDE.md).

## Third-Party Notice

VTT Chat App is a fan-built project. It is not affiliated with, endorsed by, or intended to compete with Wizards of the Coast or D&D Beyond. It does not embed or scrape D&D Beyond. The optional character import (off unless the operator turns it on) reads only publicly available character pages, and we will happily change or remove it if that ever raises a concern — open an issue any time.

_Dungeons & Dragons and D&D Beyond are trademarks of Wizards of the Coast LLC._

## License

[GNU AGPL v3.0](LICENSE)
