# Roadmap

**Purpose:** The plan for VTT Chat App, derived from [.claude/CLAUDE.md](.claude/CLAUDE.md): what was delivered, in order, and what is next. **This file is a summary on purpose.** The design, the decisions and who made them, and the build record for every closed stage are in the [build tracker](docs/tracker/README.md); what has really run, as opposed to what is built, is in [BUILD-STATUS.md](docs/BUILD-STATUS.md). Detailed task breakdowns are written per stage when it starts.

**Status legend:** 🟢 Done · 🟡 In Progress · ⚪ Not Started · ⚫ Superseded

**Sequencing rule:** prove the riskiest cross-cutting unknowns first, before investing in feature breadth. State discipline ([Stage 0.5](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#state-and-resilience-rules)) is locked in before any stateful UI is built.

**Principles every stage inherits** (from [CLAUDE.md §2](.claude/CLAUDE.md)): self-host first with zero cloud reliance; cloud is an optional advanced adapter; the server is the source of truth; consent is visible; quiet when idle.

---

## Where we are (2026-12-04)

**Stages 0 to 14 are built and closed:** a problem found in any of them is a bug, fixed in a patch. The latest release is **0.7.1** (2026-12-03, protocol 5): handouts, history and the table cards. **0.7.2** (the DM's hand) is built and out as dev builds (`v0.7.2-dev.1` to `dev.3`), waiting to be tried on real machines before its release; then the soundboard patches. What each release changed is in [CHANGELOG.md](CHANGELOG.md); what has really run is in [BUILD-STATUS.md](docs/BUILD-STATUS.md); the long notes of finished work (stages 13 to 15) are in [the tracker](docs/tracker/0.6.3-TO-0.7.1-ROADMAP-DETAIL.md).

| Stage                          | State | What was delivered                                                                                                                                                                                           | Detail                                                                                                                            |
| ------------------------------ | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| 0 Foundations                  | 🟢    | Monorepo (npm and Cargo workspaces), lint, format, CI and conventions.                                                                                                                                       | [detail](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#foundations)                                                        |
| 0.5 State and resilience       | 🟢    | The rules for client state on long sessions (leaf isolation, no-op guards, hidden is the default).                                                                                                           | [detail](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#state-and-resilience-rules)                                         |
| 1 Pivot cleanup                | 🟢    | The old browser-overlay design removed and the repo rewritten (v0.2.0).                                                                                                                                      | [detail](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#0.2.0-foundations-in-place)                                         |
| 2 Audio and records spike      | 🟢    | The Rust audio and LiveKit client, echo cancellation, the cue player and Egress recording, measured on real machines.                                                                                        | [detail](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#audio-and-records-spike)                                            |
| 3 Server core                  | 🟢    | Accounts, campaigns, invites, DM swap, the REST and WebSocket layer with replay, Postgres and Valkey, recording consent and the Admin CLI, in both install tiers.                                            | [detail](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#server-core)                                                        |
| 3b Deployment buildout         | 🟢    | Published images, the one-command installer, the protocol handshake, server-chosen client builds, web onboarding and Devices.                                                                                | [detail](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#deployment-buildout-added-2026-11-11)                               |
| 4 Tray client                  | 🟢    | The system-tray app: main window, voice and mixer, status, notifications, auto-rejoin, autostart and the updater.                                                                                            | [detail](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#tray-client)                                                        |
| 5 Records and AI summaries     | 🟢    | Per-speaker recording, Whisper, and a scribe then a bard, on the operator's own hardware (or a remote one, with fallback); search; DM-only summaries.                                                        | [detail](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#records-and-ai-summaries-core)                                      |
| 6 Table features               | 🟢    | Chat and whispers, handouts, loot, party splits, the soundboard, schedule and RSVP. Voice whispers were dropped.                                                                                             | [detail](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#table-features)                                                     |
| 7 Web app                      | 🟢    | The same app on any device at `/app`, with chat commands, history and handouts.                                                                                                                              | [detail](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#mobile-web-app)                                                     |
| 8 Operations                   | 🟢    | `vtt-admin`, the public status page, backup and restore.                                                                                                                                                     | [detail](docs/tracker/0.2-to-0.4-FOUNDATIONS-TO-OPERATIONS.md#operations-admin-cli-and-status-page)                               |
| 9 Hardening                    | 🟢    | The idle-CPU cause found and fixed, container hardening, records a CPU-only server can keep up with, updates that clean up after themselves.                                                                 | [detail](docs/tracker/0.5-HARDENING.md#cross-platform-hardening-and-production-readiness)                                         |
| 10 Integrations and loot       | 🟢    | D&D Beyond sync, single sign-on, the release pipeline, loot management and chat history. The rest of its list is ideas.                                                                                      | [detail](docs/tracker/0.5-INTEGRATIONS-AND-LOOT.md#optional-integrations-advanced-users)                                          |
| 11 Protocol 4 and verification | 🟢    | 0.6.0 (protocol 4): loot re-drop and confirm, the soundboard, DM Notes, the glossary, the storyteller setting, the off-site notice, sheet details. 0.6.1: the sound deck, the phone table page, macOS Intel. | [detail](docs/tracker/0.6.0-PROTOCOL-4.md#protocol-4-and-verification-060-and-061-planned-2026-11-18)                             |
| 12 Storytelling                | 🟢    | The Claude and OpenAI connectors, a glossary into Whisper and corrections, a structured scribe, the Chronicler, campaign memory and five storytellers. **Unit-tested only; none has met a real session.**    | [detail](docs/tracker/0.6.2-STORYTELLING.md#storytelling-roles-personas-and-campaign-memory-idea-2026-11-17-scheduled-2026-11-18) |
| 13 Quality validation          | 🟢    | Closed 2026-11-24 (Andy). The demo campaign run end to end on real hardware, the manual sweep accepted, chunking built; problems from here are bugs.                                                         | [detail](docs/tracker/0.6-QUALITY-VALIDATION.md)                                                                                  |
| 14 Polish on protocol 4        | 🟢    | 0.6.3 to 0.6.7, no wire change: a font for every language, one icon set, language spans, History tabs, the voice tone presets, the table's new layout and the soundboard window.                             | [detail](docs/tracker/0.6.3-TO-0.7.1-ROADMAP-DETAIL.md)                                                                           |
| 15 Protocol 5 (0.7.x)          | 🟡    | 0.7.0 (the wire contract, Postgres 18, Valkey 9.1) is released; 0.7.1 (handouts, history, table cards, the update screen) is released; 0.7.2 is built (dev builds); the soundboard patches are to do.        | [below](#stage-15-protocol-5-07x)                                                                                                 |
| 16 Campaign memory (0.8.0)     | ⚪    | The knowledge graph, the lore pipeline and memory in the glossary, on their own protocol 6 bump after a design pass.                                                                                         | [below](#stage-16-campaign-memory-protocol-6-080)                                                                                 |
| 17 to 19                       | ⚪    | Ideas, not scheduled: Linux package repositories; a pinned self-signed certificate; several workers.                                                                                                         | [below](#stages-17-to-19-ideas-not-scheduled)                                                                                     |
| Future ideas                   | ⚪    | Parked, undesigned.                                                                                                                                                                                          | [below](#future-ideas)                                                                                                            |

```mermaid
flowchart LR
  A["Stages 0 to 14<br/>built and closed"] --> C["Stage 15<br/>protocol 5<br/>(0.7.x)"]
  C --> M["Stage 16<br/>campaign memory<br/>protocol 6 (0.8.0)"]
  M -.-> D["Stages 17 to 19<br/>and future ideas"]
```

---

## Stage 15: protocol 5 (0.7.x)

**The rule (Andy, 2026-12-02):** the wire contract for protocol 5 was frozen before 0.7.0 was built; a field that turns up later waits for 0.8.0, unless Andy decides otherwise (0.7.1 added three list fields on purpose). The wire inventory is in [the tracker](docs/tracker/specs/2026-12-02-protocol-5-wire-inventory.md); the original notes for every item are in [the detail file](docs/tracker/0.6.3-TO-0.7.1-ROADMAP-DETAIL.md).

### 0.7.0: the contract ✅ (released 2026-12-02)

The frozen contract and the server side of every row, the small uses in both apps, the five 0.6.7 findings, **Postgres 18 and Valkey 9.1**.

### 0.7.1: handouts, history and the table ✅ (released 2026-12-03)

| Item                                                                                                                                                                         | State        |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Handouts: pins, archive, sharing with chosen players, filters, tags                                                                                                          | ✅ both apps |
| History: read and unread, the title in the list, search that opens at its match                                                                                              | ✅ both apps |
| The table card (one card for every table selector, answer counts, DM and role)                                                                                               | ✅ both apps |
| The "Update needed" screen (a protocol change blocks the desktop app until updated)                                                                                          | ✅ desktop   |
| DM wording everywhere; top-bar count badges                                                                                                                                  | ✅           |
| Tried on a real desktop and phone (dev.3). Still unproven: the Windows and macOS right-click menu, the phone's picture upload, the update screen against a real newer server | ⚪ watch     |

### 0.7.2: the DM's hand (built; dev builds 1 to 3, 2026-12-04)

All of its wire is already in protocol 5, so it needs no bump. **Every item is built and unit-tested; none has yet been run on real machines.** That run, and the release, are what is left.

**Decided (Andy, 2026-12-03):** all six items ship together, built in this order: the help guides; the aside and the mute request; then activity, `/npc` and the sheet link.

- **Aside:** audio only (no private chat); a banner for everyone; it ends for all at the timer or when the DM or the player ends it; never recorded.
- **Mute request:** the player's app names the DM who asked and offers a one-click unmute; the DM sees that the request landed.
- **Weekly digest:** sent only when the operator has set up mail, off by default, each player opts in.
- **`/npc`:** chat and history show the NPC's name; only the DM sees who sent it. Languages use the existing language spans.
- **D&D Beyond sheet:** a player opens their own, the DM opens anyone's; it opens in the system browser on desktop and phone.

- 🟡 **The DM takes a player aside.** Built, not yet run on real machines (design: [aside and mute](docs/tracker/specs/2026-12-04-0.7.2-aside-and-mute-design.md)): the player can end it, an elapsed clock for everyone (no limit; Andy, 2026-12-04), one fixed **Ctrl+Shift+E** hotkey that ends it, effects off while it lasts (only the running scene carries on), and it is never recorded.
- 🟡 **The DM mutes a player who left their microphone open.** Built, not yet run on real machines: **Ask to mute** on a player's portrait; their app mutes, names the DM and offers a one-click Unmute; the DM sees whether it landed. The DM can never unmute anyone.
- 🟡 **Activity on the tables you are not in.** Built, not yet run on real machines (design: [table activity](docs/tracker/specs/2026-12-04-0.7.2-table-activity-design.md)): a calm count per table in the switcher and a dot when a recording starts (desktop and phone), a None / Own / Default level in both apps, chat marked read while it is on screen, and an opt-in weekly email of counts (off for everyone until they turn it on; needs `SMTP_URL`; `DIGEST_DAY`, `DIGEST_HOUR`).
- 🟡 **`/npc`: the DM speaks as a character.** Built, not yet run on real machines (design: [/npc](docs/tracker/specs/2026-12-04-0.7.2-npc-design.md)): `/npc [language] <name> "words"` and `/npc do <name> "action"`, DM only, in both apps; players never receive the DM's account on such a line (live, replay, snapshot or History). The desktop app remembers the characters you have spoken as (per table, on this computer) and offers them as you type; the campaign's own list of NPCs waits for Stage 16.
- 🟡 **Open a player's D&D Beyond sheet** from their card, in the default browser. Built, not yet run on real machines: an icon at the top right of the hover card and the larger details (desktop) and of the rail card and details (phone); anyone at the table may open anyone's linked sheet; only a D&D Beyond character address is ever opened.
- 🟡 **Help guides that ship with each version (Andy, 2026-12-03). Built, not yet run against a real server and app.** Four pages, each version free to change them: **Install**, **Player**, **DM** and **Operator**. Each has a Contents button built from its headings (the guides themselves carry no contents list or section numbers, 2026-12-04), and the screenshots were all retaken from the 0.7.2 screens on 2026-12-04.
  - **Web app:** a **Help** item in the phone menu before **Status**, and a divider before **Sign out**. Outside chat the Player and DM guides are both reachable from the Help page (nothing sensitive in them); the guides are served by the server, so they match its version.
  - **`/help` in chat, both apps:** the desktop opens a help window showing **just the page for your role** (a DM can switch to the player's page to guide someone); the web app detects the role from the table you are in and opens the same page.
  - **Operator guide:** not in any menu. `vtt-admin` prints a direct link to it at the end of its set-up output and again from `vtt-admin help`, replacing today's link to the file on GitHub.
  - **Decided (Andy, 2026-12-03):** the guides are **Markdown held on the server**. The web app draws them as pages; the desktop help window **downloads the Markdown from the server and renders it locally** (the app still shows only its own pages, never remote ones), so each server's guides match its version. A copy bundled in the app is only a fallback if fetching proves unworkable. The **Operator guide is unlisted**: no menu link, a plain address that `vtt-admin` prints; anyone who guesses it can read it (it holds no secrets), so no sign-in.
  - **To check when building:** serve the guides from a plain path such as `/help/` (like `/updates`), **not** under `/api`, so no REST route is added and the contract guard and protocol number stay as they are; the guides' screenshots must be served too; and the desktop window says so plainly when the server cannot be reached or is too old to have the guides.

### 0.7.x patches (no wire change; to do)

- ⚪ **Hot slots** on the soundboard (quick slots on the number keys 1 to 5): the server stores them, the screen is to do. Favourites and Recent extend the 0.6.7 design; nothing there is reshuffled.
- ⚪ **Voice presets: add a voice by editing the data file alone**, with no code change.
- ⚪ **The DM's character voices need tuning** (what was wrong was not said): extend the voice test to the character voices so each can be compared.
- ⚪ **Longer audio slices for a remote Whisper.** Window size by backend (minutes for a GPU, short for CPU) with the silence-split boundaries kept and the upload limit respected; measure first on a real session.
- ⚪ **Real progress-watching for a local LLM call** (stream the tokens, so a slow call is extended and only a silent one is stuck). Likely designed with Stage 16's call shape.
- ⚪ Anything found in testing that needs no field. A fix that does need one waits for 0.8.0.

**Done when:** the DM's aside, mute and other-table activity work with visible consent, and the patches above are built.

---

## Stage 16: campaign memory, protocol 6 (0.8.0)

**Status:** ⚪ Not started. A **design pass comes first** (the graph, the lore pipeline and the glossary together, and the full wire list), and the contract is frozen from it; nothing is built before then. The cost, accepted: a second whole-stack update (0.7 to 0.8).

- ⚪ **Campaign knowledge graph as the core memory** (events, entities, relationships, story threads), so each AI call gets a small pre-resolved package and cost stays flat as a campaign grows. Andy's draft specs: [CAMPAIGN-GRAPH-MEMORY.md](docs/architecture/CAMPAIGN-GRAPH-MEMORY.md).
- ⚪ **Memory in the glossary, and the lore pipeline.** The glossary becomes the one place for names, places and lore. "Import lore" is an AI pipeline, not an upload: structured notes (read with no AI call), unstructured text, or an audio narration the DM records. It extracts, reconciles with what memory holds (never overwriting the DM's own entries), and the DM previews and ticks what to keep. Imported entries are DM-only by default, and the narration audio is deleted once transcribed.
- ⚪ **Glossary suggestions filled from memory**, so Whisper learns them; **`/npc` choosing from the NPCs met so far**.

The full original notes for these, including the likely wire shape and the tests that matter, are in [the detail file](docs/tracker/0.6.3-TO-0.7.1-ROADMAP-DETAIL.md#stage-16--campaign-memory-protocol-6-and-080-planned-2026-12-02).

---

## Stages 17 to 19: ideas, not scheduled

- ⚪ **Stage 17: Linux package repositories, served by the server.** CI builds and signs APT and DNF repositories per release line; the server mirrors and serves only its own line, behind an operator switch (`LINUX_REPOS`); a one-line setup from the download page. The server never holds the signing key. Design: [PACKAGE-DISTRIBUTION.md](docs/architecture/PACKAGE-DISTRIBUTION.md#server-hosted-linux-repositories-designed-2026-11-19).
- ⚪ **Stage 18: a self-signed certificate the app can pin.** For operators with no domain: the installer prints the certificate's fingerprint, the app asks the player to confirm it once (or the invite carries it) and then accepts only that certificate. Open: whether the voice library can pin, and whether phone browsers are worth supporting in this mode.
- ⚪ **Stage 19: several workers.** Let an operator with the hardware run more than one processing worker, with a fair share between tables. Today there is one worker per database and one table's sessions stay in recorded order. Open: whether a worker is tied to one backend.

---

## Future ideas

Parked on 2026-11-21 (Andy). **None is scheduled or designed enough to build**; each needs a design conversation first. Those marked _wire_ would need a protocol bump.

| Idea                                                                                                            | Needs         | Written down                                                                 |
| --------------------------------------------------------------------------------------------------------------- | ------------- | ---------------------------------------------------------------------------- |
| **Localise the app** (translate the interface; needs a string catalogue and a language setting)                 | probably none | [0.6.7 cleanup survey](docs/tracker/0.6.7-CLEANUP-SURVEY.md)                 |
| **Customisable global hotkeys**, a Hotkeys tab in Settings (Linux needs the Global Shortcuts portal on Wayland) | none          | [PLAYER-GUIDE.md](docs/guides/PLAYER-GUIDE.md)                               |
| Per-character languages and polyglot masking                                                                    | _wire_        | [CHAT-COMMANDS.md](docs/architecture/CHAT-COMMANDS.md)                       |
| Game Icons for RPG pictures lucide says weakly (audited 2026-11-25, not adopted)                                | none          | [ICONOLOGY.md](docs/architecture/ICONOLOGY.md)                               |
| A soundboard that pops out into a mixing-deck window                                                            | client only   | [PLAYER-GUIDE.md](docs/guides/PLAYER-GUIDE.md)                               |
| Web push for the phone web app                                                                                  | _wire_        | [MOBILE-WEB-APP.md](docs/architecture/MOBILE-WEB-APP.md)                     |
| The Admin quick-access screen (connection status, devices)                                                      | _wire_        | [.claude/intent.md](.claude/intent.md)                                       |
| Package-manager distribution (winget, AUR, Homebrew tap)                                                        | none          | [PACKAGE-DISTRIBUTION.md](docs/architecture/PACKAGE-DISTRIBUTION.md)         |
| Cloudflare TURN, Realtime SFU and Pages                                                                         | none          | [DEPLOYMENT-AND-TRANSPORT.md](docs/architecture/DEPLOYMENT-AND-TRANSPORT.md) |
| Cloud transcription providers beyond a remote Whisper                                                           | none          | [0.5 integrations](docs/tracker/0.5-INTEGRATIONS-AND-LOOT.md)                |
| Portrait art for the five storytellers; a shouts clip                                                           | none          | [0.6.0 record](docs/tracker/0.6.0-PROTOCOL-4.md)                             |
| A spoken consent cue (the cues are synthesised tones)                                                           | none          | [BUILD-STATUS.md](docs/BUILD-STATUS.md)                                      |
| The Anthropic Batch API                                                                                         | none          | [RECORDING-AND-SUMMARIES.md](docs/architecture/RECORDING-AND-SUMMARIES.md)   |
| Recording a lore narration in the web app                                                                       | _wire_        | Stage 16                                                                     |
| D&D Beyond game log sync and character backstories (they need a DDB login, which the current rule forbids)      | _wire_        | [DDB-SYNC.md](docs/architecture/DDB-SYNC.md)                                 |

**Advanced audio, parked (Andy, 2026-11-30).** Triggers, the timeline editor, macros, FX macros, content packs and AI-generated sounds go beyond CLAUDE.md §13 and §19, so none is scheduled until Andy decides they are in scope: [AUDIO-PLATFORM-ARCHITECTURE.md](docs/architecture/AUDIO-PLATFORM-ARCHITECTURE.md), [SOUNDBOARD-REDESIGN.md](docs/architecture/SOUNDBOARD-REDESIGN.md), [VOICE-PRESET-REFACTOR.md](docs/architecture/VOICE-PRESET-REFACTOR.md).

---

## Out of Scope

Per [CLAUDE.md §13](.claude/CLAUDE.md) — not planned at any stage: an embedded browser or any page injection, browser extensions, a Docker-only deployment (native stays supported), an admin web UI, VTT features (maps, tokens, dice, sheets), video, Rust backend services, a hard dependency on any cloud service, a Spectator role, or a formal session state machine.

## See Also

- [.claude/CLAUDE.md](.claude/CLAUDE.md) — full architecture spec and constraints
- [docs/tracker/README.md](docs/tracker/README.md) — the build tracker: design, decisions and build record per stage
- [docs/BUILD-STATUS.md](docs/BUILD-STATUS.md) — what is built against what has really run
- [.claude/intent.md](.claude/intent.md) — current threads and the open design topics
- [docs/architecture/OVERVIEW.md](docs/architecture/OVERVIEW.md) — system diagram and module responsibilities
- [docs/architecture/RECORDING-AND-SUMMARIES.md](docs/architecture/RECORDING-AND-SUMMARIES.md)
- [docs/architecture/DEPLOYMENT-AND-TRANSPORT.md](docs/architecture/DEPLOYMENT-AND-TRANSPORT.md)
- [docs/architecture/STATE-AND-RESILIENCE.md](docs/architecture/STATE-AND-RESILIENCE.md)
- [docs/architecture/PACKAGE-DISTRIBUTION.md](docs/architecture/PACKAGE-DISTRIBUTION.md) — package-manager distribution (future idea)
